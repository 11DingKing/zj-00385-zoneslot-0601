const dayjs = require("dayjs");
const db = require("../db");

const RECURRING_STATUS = {
  ACTIVE: "active",
  INACTIVE: "inactive",
  COMPLETED: "completed",
};

const RECURRING_TYPE = {
  COURSE: "course",
  PARTY: "party",
  OTHER: "other",
};

const DAY_NAMES = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

function isTimeOverlap(start1, end1, start2, end2) {
  return dayjs(start1).isBefore(dayjs(end2)) && dayjs(end1).isAfter(dayjs(start2));
}

function checkRecurringSlotConflict(
  zoneId,
  dayOfWeek,
  startTime,
  endTime,
  startDate,
  endDate,
  excludeId = null,
) {
  const sql = `
    SELECT * FROM recurring_slots
    WHERE zone_id = ?
      AND day_of_week = ?
      AND status = 'active'
      AND id != ?
      AND date(start_date) <= date(?)
      AND date(end_date) >= date(?)
  `;
  const slots = db.prepare(sql).all(
    zoneId,
    dayOfWeek,
    excludeId || 0,
    endDate,
    startDate,
  );

  for (const slot of slots) {
    if (isTimeOverlap(`2000-01-01 ${startTime}`, `2000-01-01 ${endTime}`,
        `2000-01-01 ${slot.start_time}`, `2000-01-01 ${slot.end_time}`)) {
      return {
        conflict: true,
        slot: slot,
        message: `与"${slot.name}"（${DAY_NAMES[slot.day_of_week]} ${slot.start_time}-${slot.end_time}）时间冲突`,
      };
    }
  }
  return { conflict: false };
}

function getRecurringSlotById(id) {
  const slot = db
    .prepare(
      `
    SELECT rs.*, z.name as zone_name, u.name as creator_name
    FROM recurring_slots rs
    JOIN zones z ON rs.zone_id = z.id
    JOIN users u ON rs.created_by = u.id
    WHERE rs.id = ?
  `,
    )
    .get(id);
  return slot;
}

function listRecurringSlots({
  zoneId,
  dayOfWeek,
  status,
  type,
  startDate,
  endDate,
  page = 1,
  pageSize = 20,
} = {}) {
  let sql = `
    SELECT rs.*, z.name as zone_name, u.name as creator_name
    FROM recurring_slots rs
    JOIN zones z ON rs.zone_id = z.id
    JOIN users u ON rs.created_by = u.id
    WHERE 1=1
  `;
  const params = [];

  if (zoneId) {
    sql += " AND rs.zone_id = ?";
    params.push(zoneId);
  }
  if (dayOfWeek !== undefined && dayOfWeek !== null) {
    sql += " AND rs.day_of_week = ?";
    params.push(dayOfWeek);
  }
  if (status) {
    sql += " AND rs.status = ?";
    params.push(status);
  }
  if (type) {
    sql += " AND rs.type = ?";
    params.push(type);
  }
  if (startDate) {
    sql += " AND date(rs.end_date) >= date(?)";
    params.push(startDate);
  }
  if (endDate) {
    sql += " AND date(rs.start_date) <= date(?)";
    params.push(endDate);
  }

  const countSql = sql.replace(
    "SELECT rs.*, z.name as zone_name, u.name as creator_name",
    "SELECT COUNT(*) as total",
  );
  const total = db.prepare(countSql).get(...params).total;

  sql += " ORDER BY rs.day_of_week ASC, rs.start_time ASC LIMIT ? OFFSET ?";
  params.push(pageSize, (page - 1) * pageSize);

  const list = db.prepare(sql).all(...params);

  return { list, total, page, pageSize };
}

function createRecurringSlot({
  zoneId,
  name,
  type,
  dayOfWeek,
  startTime,
  endTime,
  startDate,
  endDate,
  capacity,
  prioritySlots,
  createdBy,
  remark,
}) {
  if (!zoneId || !name || dayOfWeek === undefined || !startTime || !endTime || !startDate || !endDate) {
    throw new Error("缺少必要参数");
  }
  if (dayOfWeek < 0 || dayOfWeek > 6) {
    throw new Error("星期值必须在0-6之间（0为周日）");
  }
  if (dayjs(startTime).isValid() && !/^\d{2}:\d{2}:\d{2}$/.test(startTime)) {
    throw new Error("开始时间格式应为 HH:MM:SS");
  }
  if (dayjs(endTime).isValid() && !/^\d{2}:\d{2}:\d{2}$/.test(endTime)) {
    throw new Error("结束时间格式应为 HH:MM:SS");
  }
  if (!dayjs(startDate).isValid() || !dayjs(endDate).isValid()) {
    throw new Error("日期格式不正确");
  }
  if (!dayjs(endDate).isAfter(dayjs(startDate))) {
    throw new Error("结束日期必须晚于开始日期");
  }

  const zone = db.prepare("SELECT * FROM zones WHERE id = ? AND is_active = 1").get(zoneId);
  if (!zone) throw new Error("功能区不存在或未启用");

  const conflict = checkRecurringSlotConflict(
    zoneId,
    dayOfWeek,
    startTime,
    endTime,
    startDate,
    endDate,
  );
  if (conflict.conflict) {
    throw new Error(conflict.message);
  }

  const slotCapacity = capacity || zone.capacity;
  const slotPrioritySlots = prioritySlots !== undefined ? prioritySlots : zone.priority_slots;
  if (slotPrioritySlots > slotCapacity) {
    throw new Error("优先名额不能大于总容量");
  }

  const result = db
    .prepare(
      `
    INSERT INTO recurring_slots (
      zone_id, name, type, day_of_week, start_time, end_time,
      start_date, end_date, capacity, priority_slots, created_by, remark
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `,
    )
    .run(
      zoneId,
      name,
      type || RECURRING_TYPE.COURSE,
      dayOfWeek,
      startTime,
      endTime,
      startDate,
      endDate,
      slotCapacity,
      slotPrioritySlots,
      createdBy,
      remark || null,
    );

  return getRecurringSlotById(result.lastInsertRowid);
}

function updateRecurringSlot(
  id,
  {
    name,
    type,
    dayOfWeek,
    startTime,
    endTime,
    startDate,
    endDate,
    capacity,
    prioritySlots,
    status,
    remark,
  },
) {
  const slot = getRecurringSlotById(id);
  if (!slot) throw new Error("周期时段不存在");

  const updates = [];
  const params = [];

  if (name !== undefined) {
    updates.push("name = ?");
    params.push(name);
  }
  if (type !== undefined) {
    updates.push("type = ?");
    params.push(type);
  }
  if (dayOfWeek !== undefined) {
    if (dayOfWeek < 0 || dayOfWeek > 6) throw new Error("星期值必须在0-6之间");
    updates.push("day_of_week = ?");
    params.push(dayOfWeek);
  }
  if (startTime !== undefined) {
    updates.push("start_time = ?");
    params.push(startTime);
  }
  if (endTime !== undefined) {
    updates.push("end_time = ?");
    params.push(endTime);
  }
  if (startDate !== undefined) {
    updates.push("start_date = ?");
    params.push(startDate);
  }
  if (endDate !== undefined) {
    updates.push("end_date = ?");
    params.push(endDate);
  }
  if (capacity !== undefined) {
    updates.push("capacity = ?");
    params.push(capacity);
  }
  if (prioritySlots !== undefined) {
    updates.push("priority_slots = ?");
    params.push(prioritySlots);
  }
  if (status !== undefined) {
    updates.push("status = ?");
    params.push(status);
  }
  if (remark !== undefined) {
    updates.push("remark = ?");
    params.push(remark || null);
  }

  if (updates.length === 0) return slot;

  const newDayOfWeek = dayOfWeek !== undefined ? dayOfWeek : slot.day_of_week;
  const newStartTime = startTime !== undefined ? startTime : slot.start_time;
  const newEndTime = endTime !== undefined ? endTime : slot.end_time;
  const newStartDate = startDate !== undefined ? startDate : slot.start_date;
  const newEndDate = endDate !== undefined ? endDate : slot.end_date;

  if (dayOfWeek !== undefined || startTime !== undefined || endTime !== undefined ||
      startDate !== undefined || endDate !== undefined) {
    const conflict = checkRecurringSlotConflict(
      slot.zone_id,
      newDayOfWeek,
      newStartTime,
      newEndTime,
      newStartDate,
      newEndDate,
      id,
    );
    if (conflict.conflict) {
      throw new Error(conflict.message);
    }
  }

  if (capacity !== undefined || prioritySlots !== undefined) {
    const newCapacity = capacity !== undefined ? capacity : slot.capacity;
    const newPrioritySlots = prioritySlots !== undefined ? prioritySlots : slot.priority_slots;
    if (newPrioritySlots > newCapacity) {
      throw new Error("优先名额不能大于总容量");
    }
  }

  updates.push("updated_at = datetime('now', 'localtime')");
  params.push(id);
  db.prepare(`UPDATE recurring_slots SET ${updates.join(", ")} WHERE id = ?`).run(
    ...params,
  );
  return getRecurringSlotById(id);
}

function deleteRecurringSlot(id) {
  const slot = getRecurringSlotById(id);
  if (!slot) throw new Error("周期时段不存在");

  const hasBookings = db
    .prepare("SELECT COUNT(*) as cnt FROM bookings WHERE recurring_slot_id = ?")
    .get(id).cnt > 0;
  if (hasBookings) {
    throw new Error("该周期时段已有预约记录，无法删除，建议改为停用");
  }

  db.prepare("DELETE FROM recurring_slots WHERE id = ?").run(id);
  return { success: true };
}

function generateBookingsForSlot(slotId, targetWeeks = 4) {
  const slot = getRecurringSlotById(slotId);
  if (!slot) throw new Error("周期时段不存在");
  if (slot.status !== RECURRING_STATUS.ACTIVE) {
    throw new Error("只有活跃状态的周期时段可以生成预约");
  }

  const zone = db.prepare("SELECT * FROM zones WHERE id = ?").get(slot.zone_id);
  const today = dayjs();
  const slotStart = dayjs(slot.start_date);
  const slotEnd = dayjs(slot.end_date);

  let current = today.startOf("day");
  if (slotStart.isAfter(current)) current = slotStart;

  const generatedDates = [];
  for (let i = 0; i < targetWeeks * 7; i++) {
    if (current.isAfter(slotEnd)) break;
    if (current.day() === slot.day_of_week) {
      generatedDates.push(current.format("YYYY-MM-DD"));
    }
    current = current.add(1, "day");
  }

  if (generatedDates.length === 0) {
    return { generated: 0, message: "没有需要生成的预约日期" };
  }

  const insertStmt = db.prepare(`
    INSERT INTO bookings (
      zone_id, user_id, recurring_slot_id, start_time, end_time,
      status, is_priority, remark
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const checkStmt = db.prepare(`
    SELECT COUNT(*) as cnt FROM bookings
    WHERE zone_id = ? AND recurring_slot_id = ?
      AND date(start_time) = date(?)
      AND status != 'cancelled'
  `);

  const tx = db.transaction((dates) => {
    let count = 0;
    for (const date of dates) {
      const existing = checkStmt.get(slot.zone_id, slot.id, date).cnt;
      if (existing > 0) continue;

      const startTime = `${date} ${slot.start_time}`;
      const endTime = `${date} ${slot.end_time}`;

      const blockBooking = insertStmt.run(
        slot.zone_id,
        slot.created_by,
        slot.id,
        startTime,
        endTime,
        "blocked",
        0,
        `${slot.name}（周期预约占位）`,
      );
      count++;
    }
    return count;
  });

  const count = tx(generatedDates);
  return {
    generated: count,
    dates: generatedDates,
    message: `成功生成 ${count} 条周期预约占位记录`,
  };
}

function generateAllUpcomingBookings(targetWeeks = 4) {
  const slots = db
    .prepare("SELECT * FROM recurring_slots WHERE status = 'active'")
    .all();

  const results = [];
  for (const slot of slots) {
    try {
      const result = generateBookingsForSlot(slot.id, targetWeeks);
      results.push({
        slotId: slot.id,
        slotName: slot.name,
        ...result,
      });
    } catch (e) {
      results.push({
        slotId: slot.id,
        slotName: slot.name,
        error: e.message,
      });
    }
  }
  return results;
}

function getRecurringSlotBookings(slotId, startDate, endDate) {
  let sql = `
    SELECT b.*, z.name as zone_name, u.name as user_name, u.phone as user_phone
    FROM bookings b
    JOIN zones z ON b.zone_id = z.id
    JOIN users u ON b.user_id = u.id
    WHERE b.recurring_slot_id = ?
  `;
  const params = [slotId];

  if (startDate) {
    sql += " AND date(b.start_time) >= date(?)";
    params.push(startDate);
  }
  if (endDate) {
    sql += " AND date(b.start_time) <= date(?)";
    params.push(endDate);
  }

  sql += " ORDER BY b.start_time ASC";
  return db.prepare(sql).all(...params);
}

function getBlockedSlotsForZone(zoneId, checkDate) {
  const date = dayjs(checkDate || dayjs().format("YYYY-MM-DD"));
  const dayOfWeek = date.day();
  const dateStr = date.format("YYYY-MM-DD");

  const sql = `
    SELECT rs.*, z.name as zone_name
    FROM recurring_slots rs
    JOIN zones z ON rs.zone_id = z.id
    WHERE rs.zone_id = ?
      AND rs.status = 'active'
      AND rs.day_of_week = ?
      AND date(rs.start_date) <= date(?)
      AND date(rs.end_date) >= date(?)
  `;

  const slots = db.prepare(sql).all(zoneId, dayOfWeek, dateStr, dateStr);
  return slots.map((s) => ({
    ...s,
    startDateTime: `${dateStr} ${s.start_time}`,
    endDateTime: `${dateStr} ${s.end_time}`,
  }));
}

module.exports = {
  RECURRING_STATUS,
  RECURRING_TYPE,
  DAY_NAMES,
  getRecurringSlotById,
  listRecurringSlots,
  createRecurringSlot,
  updateRecurringSlot,
  deleteRecurringSlot,
  generateBookingsForSlot,
  generateAllUpcomingBookings,
  getRecurringSlotBookings,
  getBlockedSlotsForZone,
  checkRecurringSlotConflict,
};
