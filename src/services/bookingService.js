const dayjs = require("dayjs");
const db = require("../db");

const BOOKING_STATUS = {
  PENDING: "pending",
  CHECKED_IN: "checked_in",
  COMPLETED: "completed",
  CANCELLED: "cancelled",
  MISSED: "missed",
};

const MAX_MISSED_COUNT = 3;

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

function createBooking({ zoneId, userId, startTime, endTime, remark }) {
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

  checkUserMissedLimit(userId);

  const userConflict = getUserActiveBookingsAtTime(userId, startTime, endTime);
  if (userConflict) {
    throw new Error(
      `该时段您已有"${userConflict.zone_name}"的预约，同一时段不能预约多个功能区`,
    );
  }

  db.exec("BEGIN IMMEDIATE");
  try {
    const currentCount = getActiveBookingsCount(zoneId, startTime, endTime);
    if (currentCount >= zone.capacity) {
      throw new Error("该时段容量已满，请选择其他时段");
    }

    const result = db
      .prepare(
        `
      INSERT INTO bookings (zone_id, user_id, start_time, end_time, status, remark)
      VALUES (?, ?, ?, ?, ?, ?)
    `,
      )
      .run(
        zoneId,
        userId,
        startTime,
        endTime,
        BOOKING_STATUS.PENDING,
        remark || null,
      );

    db.exec("COMMIT");
    return getBookingById(result.lastInsertRowid);
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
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
  if (booking.status !== BOOKING_STATUS.PENDING) {
    throw new Error("只有待签到的预约可以取消");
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

  return getBookingById(id);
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
  createBooking,
  getBookingById,
  listBookings,
  cancelBooking,
  checkinBooking,
  processMissedBookings,
  completeCheckedInBookings,
  getActiveBookingsCount,
  isTimeOverlap,
  checkUserMissedLimit,
  checkUserCheckinEligibility,
  getUserActiveBookingsAtTime,
};
