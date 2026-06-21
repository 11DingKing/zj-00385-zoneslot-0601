const dayjs = require("dayjs");
const db = require("../db");

const WAITLIST_STATUS = {
  WAITING: "waiting",
  NOTIFIED: "notified",
  CONVERTED: "converted",
  EXPIRED: "expired",
  CANCELLED: "cancelled",
};

function getWaitlistById(id) {
  const item = db
    .prepare(
      `
    SELECT w.*, z.name as zone_name, u.name as user_name, u.phone as user_phone,
           u.is_priority as user_is_priority, u.priority_type as user_priority_type
    FROM booking_waitlist w
    JOIN zones z ON w.zone_id = z.id
    JOIN users u ON w.user_id = u.id
    WHERE w.id = ?
  `,
    )
    .get(id);
  return item;
}

function listWaitlist({
  zoneId,
  userId,
  status,
  startDate,
  endDate,
  page = 1,
  pageSize = 20,
} = {}) {
  let sql = `
    SELECT w.*, z.name as zone_name, u.name as user_name, u.phone as user_phone,
           u.is_priority as user_is_priority, u.priority_type as user_priority_type
    FROM booking_waitlist w
    JOIN zones z ON w.zone_id = z.id
    JOIN users u ON w.user_id = u.id
    WHERE 1=1
  `;
  const params = [];

  if (zoneId) {
    sql += " AND w.zone_id = ?";
    params.push(zoneId);
  }
  if (userId) {
    sql += " AND w.user_id = ?";
    params.push(userId);
  }
  if (status) {
    sql += " AND w.status = ?";
    params.push(status);
  }
  if (startDate) {
    sql += " AND date(w.start_time) >= date(?)";
    params.push(startDate);
  }
  if (endDate) {
    sql += " AND date(w.start_time) <= date(?)";
    params.push(endDate);
  }

  const countSql = sql.replace(
    "SELECT w.*, z.name as zone_name, u.name as user_name, u.phone as user_phone, u.is_priority as user_is_priority, u.priority_type as user_priority_type",
    "SELECT COUNT(*) as total",
  );
  const total = db.prepare(countSql).get(...params).total;

  sql += " ORDER BY w.is_priority DESC, w.position ASC, w.created_at ASC LIMIT ? OFFSET ?";
  params.push(pageSize, (page - 1) * pageSize);

  const list = db.prepare(sql).all(...params);

  return { list, total, page, pageSize };
}

function getNextPosition(zoneId, startTime, endTime, recurringSlotId = null) {
  const sql = `
    SELECT COALESCE(MAX(position), 0) + 1 as next_pos
    FROM booking_waitlist
    WHERE zone_id = ?
      AND date(start_time) = date(?)
      AND start_time = ?
      AND end_time = ?
      AND status = 'waiting'
      ${recurringSlotId ? "AND recurring_slot_id = ?" : "AND recurring_slot_id IS NULL"}
  `;
  const params = recurringSlotId
    ? [zoneId, startTime, startTime, endTime, recurringSlotId]
    : [zoneId, startTime, startTime, endTime];

  const result = db.prepare(sql).get(...params);
  return result.next_pos;
}

function addToWaitlist({
  zoneId,
  userId,
  recurringSlotId,
  startTime,
  endTime,
  isPriority,
  remark,
}) {
  if (!zoneId || !userId || !startTime || !endTime) {
    throw new Error("缺少必要参数");
  }

  const start = dayjs(startTime);
  const end = dayjs(endTime);
  if (!start.isValid() || !end.isValid()) throw new Error("时间格式不正确");
  if (!end.isAfter(start)) throw new Error("结束时间必须晚于开始时间");
  if (start.isBefore(dayjs())) throw new Error("预约时间不能早于当前时间");

  const existingWaiting = db
    .prepare(
      `
    SELECT * FROM booking_waitlist
    WHERE user_id = ? AND zone_id = ?
      AND date(start_time) = date(?)
      AND start_time = ?
      AND end_time = ?
      AND status = 'waiting'
  `,
    )
    .get(userId, zoneId, startTime, startTime, endTime);
  if (existingWaiting) {
    throw new Error("您已在该时段的候补队列中");
  }

  const user = db.prepare("SELECT * FROM users WHERE id = ?").get(userId);
  if (!user) throw new Error("用户不存在");
  if (user.is_blocked) throw new Error("该用户已被限制预约");

  const finalIsPriority = isPriority !== undefined ? isPriority : (user.is_priority === 1);
  const position = getNextPosition(zoneId, startTime, endTime, recurringSlotId);

  const priorityCount = db
    .prepare(
      `
    SELECT COUNT(*) as cnt
    FROM booking_waitlist
    WHERE zone_id = ?
      AND date(start_time) = date(?)
      AND start_time = ?
      AND end_time = ?
      AND status = 'waiting'
      AND is_priority = 1
      ${recurringSlotId ? "AND recurring_slot_id = ?" : "AND recurring_slot_id IS NULL"}
  `,
    )
    .get(
      recurringSlotId
        ? [zoneId, startTime, startTime, endTime, recurringSlotId]
        : [zoneId, startTime, startTime, endTime],
    ).cnt;

  const finalPosition = finalIsPriority ? priorityCount + 1 : position;

  const result = db
    .prepare(
      `
    INSERT INTO booking_waitlist (
      zone_id, user_id, recurring_slot_id, start_time, end_time,
      position, is_priority, remark
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `,
    )
    .run(
      zoneId,
      userId,
      recurringSlotId || null,
      startTime,
      endTime,
      finalPosition,
      finalIsPriority ? 1 : 0,
      remark || null,
    );

  return getWaitlistById(result.lastInsertRowid);
}

function removeFromWaitlist(id, userId) {
  const item = getWaitlistById(id);
  if (!item) throw new Error("候补记录不存在");
  if (item.status !== WAITLIST_STATUS.WAITING && item.status !== WAITLIST_STATUS.NOTIFIED) {
    throw new Error("该候补记录已处理，无法取消");
  }
  if (item.user_id !== userId) {
    const user = db.prepare("SELECT role FROM users WHERE id = ?").get(userId);
    if (!user || user.role !== "admin") {
      throw new Error("无权取消他人候补");
    }
  }

  db
    .prepare(
      "UPDATE booking_waitlist SET status = ?, updated_at = datetime('now', 'localtime') WHERE id = ?",
    )
    .run(WAITLIST_STATUS.CANCELLED, id);

  return getWaitlistById(id);
}

function getWaitingList(zoneId, startTime, endTime, recurringSlotId = null) {
  const sql = `
    SELECT w.*, u.name as user_name, u.phone as user_phone,
           u.is_priority as user_is_priority, u.priority_type as user_priority_type
    FROM booking_waitlist w
    JOIN users u ON w.user_id = u.id
    WHERE w.zone_id = ?
      AND date(w.start_time) = date(?)
      AND w.start_time = ?
      AND w.end_time = ?
      ${recurringSlotId ? "AND w.recurring_slot_id = ?" : "AND w.recurring_slot_id IS NULL"}
      AND w.status = 'waiting'
    ORDER BY w.is_priority DESC, w.position ASC, w.created_at ASC
  `;
  const params = recurringSlotId
    ? [zoneId, startTime, startTime, endTime, recurringSlotId]
    : [zoneId, startTime, startTime, endTime];

  return db.prepare(sql).all(...params);
}

function promoteFromWaitlist(zoneId, startTime, endTime, recurringSlotId = null, count = 1) {
  const waitingList = getWaitingList(zoneId, startTime, endTime, recurringSlotId);
  if (waitingList.length === 0) {
    return { promoted: [], message: "没有候补用户" };
  }

  const toPromote = waitingList.slice(0, count);
  const promoted = [];

  for (const item of toPromote) {
    db
      .prepare(
        `
      UPDATE booking_waitlist
      SET status = ?, notified_at = datetime('now', 'localtime'), updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `,
      )
      .run(WAITLIST_STATUS.NOTIFIED, item.id);

    promoted.push({
      waitlistId: item.id,
      userId: item.user_id,
      userName: item.user_name,
      userPhone: item.user_phone,
      isPriority: item.is_priority,
      message: `候补已释放名额，请在30分钟内确认预约`,
    });
  }

  return {
    promoted,
    waitingCount: waitingList.length - count,
    message: `已通知 ${promoted.length} 名候补用户`,
  };
}

function convertWaitlistToBooking(waitlistId) {
  const item = getWaitlistById(waitlistId);
  if (!item) throw new Error("候补记录不存在");
  if (item.status !== WAITLIST_STATUS.NOTIFIED) {
    throw new Error("只有已通知的候补可以转为正式预约");
  }

  db.exec("BEGIN IMMEDIATE");
  try {
    const insertResult = db
      .prepare(
        `
      INSERT INTO bookings (
        zone_id, user_id, recurring_slot_id, start_time, end_time,
        status, is_priority, remark
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `,
      )
      .run(
        item.zone_id,
        item.user_id,
        item.recurring_slot_id,
        item.start_time,
        item.end_time,
        "pending",
        item.is_priority,
        item.remark ? `${item.remark}（候补转正）` : "候补转正",
      );

    db
      .prepare(
        `
      UPDATE booking_waitlist
      SET status = ?, updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `,
      )
      .run(WAITLIST_STATUS.CONVERTED, waitlistId);

    db.exec("COMMIT");

    return {
      bookingId: insertResult.lastInsertRowid,
      waitlistId,
      message: "候补已转为正式预约",
    };
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

function expireOldNotifications() {
  const now = dayjs();
  const cutoffTime = now.subtract(30, "minute").format("YYYY-MM-DD HH:mm:ss");

  const expired = db
    .prepare(
      `
    SELECT * FROM booking_waitlist
    WHERE status = 'notified'
      AND notified_at < datetime(?)
  `,
    )
    .all(cutoffTime);

  const stmtUpdate = db.prepare(`
    UPDATE booking_waitlist SET status = 'expired', updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `);

  const tx = db.transaction((items) => {
    for (const item of items) {
      stmtUpdate.run(item.id);
    }
    return items.length;
  });

  const count = tx(expired);

  for (const item of expired) {
    promoteFromWaitlist(
      item.zone_id,
      item.start_time,
      item.end_time,
      item.recurring_slot_id,
      1,
    );
  }

  return { expired: count, message: `已过期 ${count} 条候补通知` };
}

function cleanupExpiredWaitlist() {
  const now = dayjs().format("YYYY-MM-DD HH:mm:ss");
  const result = db
    .prepare(
      `
    UPDATE booking_waitlist
    SET status = 'expired', updated_at = datetime('now', 'localtime')
    WHERE status = 'waiting'
      AND datetime(start_time) < datetime(?)
  `,
    )
    .run(now);

  return { cleaned: result.changes, message: `已清理 ${result.changes} 条过期候补` };
}

module.exports = {
  WAITLIST_STATUS,
  getWaitlistById,
  listWaitlist,
  addToWaitlist,
  removeFromWaitlist,
  getWaitingList,
  promoteFromWaitlist,
  convertWaitlistToBooking,
  expireOldNotifications,
  cleanupExpiredWaitlist,
  getNextPosition,
};
