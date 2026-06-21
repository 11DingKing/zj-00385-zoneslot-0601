const dayjs = require("dayjs");
const db = require("../db");
const recurringSlotService = require("./recurringSlotService");
const waitlistService = require("./waitlistService");

const BOOKING_STATUS = {
  PENDING: "pending",
  CHECKED_IN: "checked_in",
  COMPLETED: "completed",
  CANCELLED: "cancelled",
  MISSED: "missed",
  BLOCKED: "blocked",
};

const MAX_MISSED_COUNT = 3;
const CONFIRM_REMINDER_HOURS = 2;

function isTimeOverlap(start1, end1, start2, end2) {
  return (
    dayjs(start1).isBefore(dayjs(end2)) && dayjs(end1).isAfter(dayjs(start2))
  );
}

function isWithinOpenHours(openStart, openEnd, bookingStart, bookingEnd) {
  const bs = dayjs(bookingStart);
  const be = dayjs(bookingEnd);
  const os = dayjs(bs.format("YYYY-MM-DD") + " " + openStart);
  const oe = dayjs(bs.format("YYYY-MM-DD") + " " + openEnd);
  return !bs.isBefore(os) && !be.isAfter(oe);
}

function checkRecurringSlotConflictForBooking(zoneId, startTime, endTime) {
  const blockedSlots = recurringSlotService.getBlockedSlotsForZone(
    zoneId,
    startTime,
  );
  for (const slot of blockedSlots) {
    if (
      isTimeOverlap(startTime, endTime, slot.startDateTime, slot.endDateTime)
    ) {
      return {
        conflict: true,
        slot: slot,
        message: `该时段已被周期预约"${slot.name}"占用（${slot.start_time}-${slot.end_time}）`,
      };
    }
  }
  return { conflict: false };
}

function getPriorityBookingsCount(
  zoneId,
  startTime,
  endTime,
  excludeBookingId = null,
) {
  const rows = db
    .prepare(
      `
    SELECT COUNT(*) as cnt
    FROM bookings
    WHERE zone_id = ?
      AND status IN ('pending', 'checked_in')
      AND is_priority = 1
      AND start_time < ?
      AND end_time > ?
      ${excludeBookingId ? "AND id != ?" : ""}
  `,
    )
    .get(
      excludeBookingId
        ? [zoneId, endTime, startTime, excludeBookingId]
        : [zoneId, endTime, startTime],
    );
  return rows.cnt;
}

function getAvailableSlotsInfo(zoneId, startTime, endTime) {
  const zone = db.prepare("SELECT * FROM zones WHERE id = ?").get(zoneId);
  if (!zone) throw new Error("功能区不存在");

  const totalCapacity = zone.capacity;
  const prioritySlots = zone.priority_slots || 0;
  const regularSlots = totalCapacity - prioritySlots;

  const activeCount = getActiveBookingsCount(zoneId, startTime, endTime);
  const priorityCount = getPriorityBookingsCount(zoneId, startTime, endTime);
  const regularCount = activeCount - priorityCount;

  const regularAvailable = regularSlots - regularCount;
  const priorityAvailable = prioritySlots - priorityCount;

  return {
    totalCapacity,
    prioritySlots,
    regularSlots,
    activeCount,
    priorityCount,
    regularCount,
    regularAvailable,
    priorityAvailable,
    totalAvailable: regularAvailable + priorityAvailable,
  };
}

function getActiveBookingsCount(
  zoneId,
  startTime,
  endTime,
  excludeBookingId = null,
) {
  const rows = db
    .prepare(
      `
    SELECT COUNT(*) as cnt
    FROM bookings
    WHERE zone_id = ?
      AND status IN ('pending', 'checked_in')
      AND start_time < ?
      AND end_time > ?
      ${excludeBookingId ? "AND id != ?" : ""}
  `,
    )
    .get(
      excludeBookingId
        ? [zoneId, endTime, startTime, excludeBookingId]
        : [zoneId, endTime, startTime],
    );
  return rows.cnt;
}

function getUserActiveBookingsAtTime(
  userId,
  startTime,
  endTime,
  excludeBookingId = null,
) {
  const rows = db
    .prepare(
      `
    SELECT b.*, z.name as zone_name
    FROM bookings b
    JOIN zones z ON b.zone_id = z.id
    WHERE b.user_id = ?
      AND b.status IN ('pending', 'checked_in')
      AND b.start_time < ?
      AND b.end_time > ?
      ${excludeBookingId ? "AND b.id != ?" : ""}
    ORDER BY b.start_time ASC
    LIMIT 1
  `,
    )
    .get(
      excludeBookingId
        ? [userId, endTime, startTime, excludeBookingId]
        : [userId, endTime, startTime],
    );
  return rows || null;
}

function checkUserMissedLimit(userId) {
  const user = db
    .prepare("SELECT missed_count, is_blocked FROM users WHERE id = ?")
    .get(userId);
  if (!user) throw new Error("用户不存在");
  if (user.is_blocked) throw new Error("该用户已被限制预约");
  if (user.missed_count >= MAX_MISSED_COUNT) {
    db.prepare("UPDATE users SET is_blocked = 1 WHERE id = ?").run(userId);
    throw new Error(`爽约次数已达${MAX_MISSED_COUNT}次，暂时无法预约`);
  }
  return user;
}

function checkUserCheckinEligibility(userId) {
  const user = db
    .prepare("SELECT missed_count, is_blocked FROM users WHERE id = ?")
    .get(userId);
  if (!user) throw new Error("用户不存在");
  if (user.is_blocked) throw new Error("该用户已被限制预约，无法签到");
  return user;
}

function createBooking({
  zoneId,
  userId,
  startTime,
  endTime,
  remark,
  useWaitlist = true,
}) {
  const zone = db
    .prepare("SELECT * FROM zones WHERE id = ? AND is_active = 1")
    .get(zoneId);
  if (!zone) throw new Error("功能区不存在或未启用");

  const start = dayjs(startTime);
  const end = dayjs(endTime);

  if (!start.isValid() || !end.isValid()) throw new Error("时间格式不正确");
  if (!end.isAfter(start)) throw new Error("结束时间必须晚于开始时间");
  if (start.isBefore(dayjs())) throw new Error("预约时间不能早于当前时间");

  if (!isWithinOpenHours(zone.open_start, zone.open_end, startTime, endTime)) {
    throw new Error(
      `预约时间超出开放时间（${zone.open_start}-${zone.open_end}）`,
    );
  }

  const recurringConflict = checkRecurringSlotConflictForBooking(
    zoneId,
    startTime,
    endTime,
  );
  if (recurringConflict.conflict) {
    throw new Error(recurringConflict.message);
  }

  checkUserMissedLimit(userId);

  const userConflict = getUserActiveBookingsAtTime(userId, startTime, endTime);
  if (userConflict) {
    throw new Error(
      `该时段您已有"${userConflict.zone_name}"的预约，同一时段不能预约多个功能区`,
    );
  }

  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(userId);
  const isPriorityUser = user.is_priority === 1;

  db.exec("BEGIN IMMEDIATE");
  try {
    const slotsInfo = getAvailableSlotsInfo(zoneId, startTime, endTime);

    let canBook = false;
    let usePrioritySlot = false;

    if (isPriorityUser && slotsInfo.priorityAvailable > 0) {
      canBook = true;
      usePrioritySlot = true;
    } else if (slotsInfo.regularAvailable > 0) {
      canBook = true;
      usePrioritySlot = false;
    } else if (isPriorityUser && slotsInfo.totalAvailable > 0) {
      canBook = true;
      usePrioritySlot = false;
    }

    if (!canBook) {
      db.exec("ROLLBACK");
      if (useWaitlist) {
        const waitlistItem = waitlistService.addToWaitlist({
          zoneId,
          userId,
          startTime,
          endTime,
          isPriority: isPriorityUser,
          remark,
        });
        waitlistItem.type = "waitlist";
        waitlistItem.message = `该时段已满，已加入候补队列，当前位置：${waitlistItem.is_priority ? "优先候补" : `第${waitlistItem.position}位`}`;
        return waitlistItem;
      } else {
        throw new Error("该时段容量已满，请选择其他时段或加入候补");
      }
    }

    const result = db
      .prepare(
        `
      INSERT INTO bookings (zone_id, user_id, start_time, end_time, status, is_priority, remark)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `,
      )
      .run(
        zoneId,
        userId,
        startTime,
        endTime,
        BOOKING_STATUS.PENDING,
        usePrioritySlot ? 1 : 0,
        remark || null,
      );

    db.exec("COMMIT");
    const booking = getBookingById(result.lastInsertRowid);
    booking.type = "booking";
    booking.message = usePrioritySlot ? "已使用优先名额预约成功" : "预约成功";
    return booking;
  } catch (e) {
    try {
      db.exec("ROLLBACK");
    } catch (_) {}
    throw e;
  }
}

function confirmBooking(id, userId) {
  const booking = getBookingById(id);
  if (!booking) throw new Error("预约不存在");
  if (booking.status !== BOOKING_STATUS.PENDING) {
    throw new Error("只有待签到的预约可以确认");
  }
  if (booking.user_id !== userId) {
    const user = db.prepare("SELECT role FROM users WHERE id = ?").get(userId);
    if (!user || user.role !== "admin") {
      throw new Error("无权确认他人预约");
    }
  }

  db.prepare(
    `
    UPDATE bookings SET confirmed_at = datetime('now', 'localtime'), updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `,
  ).run(id);

  return getBookingById(id);
}

function sendConfirmationReminders() {
  const now = dayjs();
  const reminderCutoff = now
    .add(CONFIRM_REMINDER_HOURS, "hour")
    .format("YYYY-MM-DD HH:mm:ss");
  const alreadyReminded = now.format("YYYY-MM-DD HH:mm:ss");

  const pendingBookings = db
    .prepare(
      `
    SELECT b.*, z.name as zone_name, u.name as user_name, u.phone as user_phone
    FROM bookings b
    JOIN zones z ON b.zone_id = z.id
    JOIN users u ON b.user_id = u.id
    WHERE b.status = 'pending'
      AND b.confirmed_at IS NULL
      AND b.reminder_sent = 0
      AND datetime(b.start_time) <= datetime(?)
      AND datetime(b.start_time) > datetime(?)
  `,
    )
    .all(reminderCutoff, alreadyReminded);

  const stmt = db.prepare(`
    UPDATE bookings SET reminder_sent = 1, updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `);

  const tx = db.transaction((bookings) => {
    for (const b of bookings) {
      stmt.run(b.id);
    }
    return bookings.length;
  });

  const count = tx(pendingBookings);

  return {
    reminded: count,
    bookings: pendingBookings.map((b) => ({
      id: b.id,
      userId: b.user_id,
      userName: b.user_name,
      userPhone: b.user_phone,
      zoneName: b.zone_name,
      startTime: b.start_time,
      message: `请确认您的${b.zone_name}预约（${dayjs(b.start_time).format("MM-DD HH:mm")}），未确认将在开始前30分钟自动取消并释放给候补`,
    })),
  };
}

function cancelUnconfirmedBookings() {
  const now = dayjs();
  const cutoff = now.add(30, "minute").format("YYYY-MM-DD HH:mm:ss");

  const unconfirmedBookings = db
    .prepare(
      `
    SELECT * FROM bookings
    WHERE status = 'pending'
      AND confirmed_at IS NULL
      AND datetime(start_time) <= datetime(?)
  `,
    )
    .all(cutoff);

  const cancelledIds = [];
  for (const booking of unconfirmedBookings) {
    db.prepare(
      `
      UPDATE bookings SET status = ?, updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `,
    ).run(BOOKING_STATUS.CANCELLED, booking.id);
    cancelledIds.push(booking.id);

    waitlistService.promoteFromWaitlist(
      booking.zone_id,
      booking.start_time,
      booking.end_time,
      booking.recurring_slot_id,
      1,
    );
  }

  return {
    cancelled: cancelledIds.length,
    ids: cancelledIds,
    message: `已自动取消 ${cancelledIds.length} 个未确认的预约`,
  };
}

function getBookingById(id) {
  const booking = db
    .prepare(
      `
    SELECT b.*, z.name as zone_name, u.name as user_name, u.phone as user_phone
    FROM bookings b
    JOIN zones z ON b.zone_id = z.id
    JOIN users u ON b.user_id = u.id
    WHERE b.id = ?
  `,
    )
    .get(id);
  return booking;
}

function listBookings({
  zoneId,
  userId,
  status,
  date,
  page = 1,
  pageSize = 20,
} = {}) {
  let sql = `
    SELECT b.*, z.name as zone_name, u.name as user_name, u.phone as user_phone
    FROM bookings b
    JOIN zones z ON b.zone_id = z.id
    JOIN users u ON b.user_id = u.id
    WHERE 1=1
  `;
  const params = [];

  if (zoneId) {
    sql += " AND b.zone_id = ?";
    params.push(zoneId);
  }
  if (userId) {
    sql += " AND b.user_id = ?";
    params.push(userId);
  }
  if (status) {
    sql += " AND b.status = ?";
    params.push(status);
  }
  if (date) {
    sql += " AND date(b.start_time) = date(?)";
    params.push(date);
  }

  const countSql = sql.replace(
    "SELECT b.*, z.name as zone_name, u.name as user_name, u.phone as user_phone",
    "SELECT COUNT(*) as total",
  );
  const total = db.prepare(countSql).get(...params).total;

  sql += " ORDER BY b.start_time DESC LIMIT ? OFFSET ?";
  params.push(pageSize, (page - 1) * pageSize);

  const list = db.prepare(sql).all(...params);

  return { list, total, page, pageSize };
}

function cancelBooking(id, userId) {
  const booking = getBookingById(id);
  if (!booking) throw new Error("预约不存在");
  if (
    booking.status !== BOOKING_STATUS.PENDING &&
    booking.status !== BOOKING_STATUS.BLOCKED
  ) {
    throw new Error("只有待签到或被占用的预约可以取消");
  }
  if (booking.user_id !== userId) {
    const user = db.prepare("SELECT role FROM users WHERE id = ?").get(userId);
    if (!user || user.role !== "admin") {
      throw new Error("无权取消他人预约");
    }
  }

  db.prepare(
    `
    UPDATE bookings SET status = ?, updated_at = datetime('now', 'localtime') WHERE id = ?
  `,
  ).run(BOOKING_STATUS.CANCELLED, id);

  if (booking.status !== BOOKING_STATUS.BLOCKED) {
    const waitlistResult = waitlistService.promoteFromWaitlist(
      booking.zone_id,
      booking.start_time,
      booking.end_time,
      booking.recurring_slot_id,
      1,
    );
    return {
      booking: getBookingById(id),
      waitlist: waitlistResult,
    };
  }

  return { booking: getBookingById(id) };
}

function checkinBooking(id) {
  const booking = getBookingById(id);
  if (!booking) throw new Error("预约不存在");
  if (booking.status !== BOOKING_STATUS.PENDING) {
    throw new Error("只有待签到的预约可以签到");
  }

  checkUserCheckinEligibility(booking.user_id);

  const now = dayjs();
  const startTime = dayjs(booking.start_time);
  const endTime = dayjs(booking.end_time);

  if (now.isBefore(startTime.subtract(30, "minute"))) {
    throw new Error("距预约开始还有30分钟以上，暂不能签到");
  }
  if (now.isAfter(endTime)) {
    throw new Error("预约已结束，无法签到");
  }

  const userConflict = getUserActiveBookingsAtTime(
    booking.user_id,
    booking.start_time,
    booking.end_time,
    id,
  );
  if (userConflict && userConflict.status === BOOKING_STATUS.CHECKED_IN) {
    throw new Error(
      `该时段您已在"${userConflict.zone_name}"签到，同一时段不能在多个功能区签到`,
    );
  }

  db.exec("BEGIN IMMEDIATE");
  try {
    const currentCount = getActiveBookingsCount(
      booking.zone_id,
      booking.start_time,
      booking.end_time,
    );
    const zone = db
      .prepare("SELECT capacity FROM zones WHERE id = ?")
      .get(booking.zone_id);
    if (currentCount > zone.capacity) {
      throw new Error("该时段容量异常，请联系管理员");
    }

    db.prepare(
      `
      UPDATE bookings SET status = ?, checkin_time = datetime('now', 'localtime'), updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `,
    ).run(BOOKING_STATUS.CHECKED_IN, id);

    db.exec("COMMIT");
    return getBookingById(id);
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

function processMissedBookings() {
  const now = dayjs().format("YYYY-MM-DD HH:mm:ss");
  const missedBookings = db
    .prepare(
      `
    SELECT b.*, u.name as user_name
    FROM bookings b
    JOIN users u ON b.user_id = u.id
    WHERE b.status = 'pending'
      AND datetime(b.end_time) < datetime(?)
  `,
    )
    .all(now);

  const stmtUpdateBooking = db.prepare(`
    UPDATE bookings SET status = 'missed', updated_at = datetime('now', 'localtime') WHERE id = ?
  `);
  const stmtUpdateUser = db.prepare(`
    UPDATE users SET missed_count = missed_count + 1, updated_at = datetime('now', 'localtime') WHERE id = ?
  `);
  const stmtBlockUser = db.prepare(`
    UPDATE users SET is_blocked = 1 WHERE id = ? AND missed_count >= ?
  `);

  const tx = db.transaction((bookings) => {
    for (const b of bookings) {
      stmtUpdateBooking.run(b.id);
      stmtUpdateUser.run(b.user_id);
      stmtBlockUser.run(b.user_id, MAX_MISSED_COUNT);
    }
    return bookings.length;
  });

  return tx(missedBookings);
}

function completeCheckedInBookings() {
  const now = dayjs().format("YYYY-MM-DD HH:mm:ss");
  const result = db
    .prepare(
      `
    UPDATE bookings SET status = 'completed', updated_at = datetime('now', 'localtime')
    WHERE status = 'checked_in' AND datetime(end_time) < datetime(?)
  `,
    )
    .run(now);
  return result.changes;
}

module.exports = {
  BOOKING_STATUS,
  MAX_MISSED_COUNT,
  CONFIRM_REMINDER_HOURS,
  createBooking,
  confirmBooking,
  getBookingById,
  listBookings,
  cancelBooking,
  checkinBooking,
  processMissedBookings,
  completeCheckedInBookings,
  sendConfirmationReminders,
  cancelUnconfirmedBookings,
  getActiveBookingsCount,
  getPriorityBookingsCount,
  getAvailableSlotsInfo,
  checkRecurringSlotConflictForBooking,
  isTimeOverlap,
  checkUserMissedLimit,
  checkUserCheckinEligibility,
  getUserActiveBookingsAtTime,
};
