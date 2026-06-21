const db = require("../db");

function listZones({ isActive, type } = {}) {
  let sql = "SELECT * FROM zones WHERE 1=1";
  const params = [];
  if (isActive !== undefined) {
    sql += " AND is_active = ?";
    params.push(isActive ? 1 : 0);
  }
  if (type) {
    sql += " AND type = ?";
    params.push(type);
  }
  sql += " ORDER BY id ASC";
  return db.prepare(sql).all(...params);
}

function getZoneById(id) {
  return db.prepare("SELECT * FROM zones WHERE id = ?").get(id);
}

function createZone({
  name,
  type,
  description,
  capacity,
  prioritySlots,
  openStart,
  openEnd,
}) {
  if (!name || !openStart || !openEnd) {
    throw new Error("名称和开放时间不能为空");
  }
  if (!capacity || capacity < 1) {
    throw new Error("容量必须大于0");
  }
  const slotCapacity = capacity;
  const slotPrioritySlots = prioritySlots !== undefined ? prioritySlots : 0;
  if (slotPrioritySlots > slotCapacity) {
    throw new Error("优先名额不能大于总容量");
  }
  const result = db
    .prepare(
      `
    INSERT INTO zones (name, type, description, capacity, priority_slots, open_start, open_end)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `,
    )
    .run(
      name,
      type || "general",
      description || null,
      slotCapacity,
      slotPrioritySlots,
      openStart,
      openEnd,
    );
  return getZoneById(result.lastInsertRowid);
}

function updateZone(
  id,
  {
    name,
    type,
    description,
    capacity,
    prioritySlots,
    openStart,
    openEnd,
    isActive,
  },
) {
  const zone = getZoneById(id);
  if (!zone) throw new Error("功能区不存在");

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
  if (description !== undefined) {
    updates.push("description = ?");
    params.push(description);
  }
  if (capacity !== undefined || prioritySlots !== undefined) {
    const newCapacity = capacity !== undefined ? capacity : zone.capacity;
    const newPrioritySlots =
      prioritySlots !== undefined ? prioritySlots : zone.priority_slots;
    if (newPrioritySlots > newCapacity) {
      throw new Error("优先名额不能大于总容量");
    }
    if (capacity !== undefined) {
      updates.push("capacity = ?");
      params.push(capacity);
    }
    if (prioritySlots !== undefined) {
      updates.push("priority_slots = ?");
      params.push(prioritySlots);
    }
  }
  if (openStart !== undefined) {
    updates.push("open_start = ?");
    params.push(openStart);
  }
  if (openEnd !== undefined) {
    updates.push("open_end = ?");
    params.push(openEnd);
  }
  if (isActive !== undefined) {
    updates.push("is_active = ?");
    params.push(isActive ? 1 : 0);
  }

  if (updates.length === 0) return zone;

  updates.push("updated_at = datetime('now', 'localtime')");
  params.push(id);
  db.prepare(`UPDATE zones SET ${updates.join(", ")} WHERE id = ?`).run(
    ...params,
  );
  return getZoneById(id);
}

function deleteZone(id) {
  const zone = getZoneById(id);
  if (!zone) throw new Error("功能区不存在");
  const hasBookings =
    db.prepare("SELECT COUNT(*) as cnt FROM bookings WHERE zone_id = ?").get(id)
      .cnt > 0;
  if (hasBookings) throw new Error("该功能区已有预约记录，无法删除");
  db.prepare("DELETE FROM zones WHERE id = ?").run(id);
  return { success: true };
}

module.exports = {
  listZones,
  getZoneById,
  createZone,
  updateZone,
  deleteZone,
};
