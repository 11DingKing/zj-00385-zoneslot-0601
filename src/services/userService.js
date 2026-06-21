const db = require("../db");

function listUsers({ role, isPriority, page = 1, pageSize = 20 } = {}) {
  let sql = "SELECT * FROM users WHERE 1=1";
  const params = [];
  if (role) {
    sql += " AND role = ?";
    params.push(role);
  }
  if (isPriority !== undefined) {
    sql += " AND is_priority = ?";
    params.push(isPriority ? 1 : 0);
  }

  const countSql = sql.replace("SELECT *", "SELECT COUNT(*) as total");
  const total = db.prepare(countSql).get(...params).total;

  sql += " ORDER BY id DESC LIMIT ? OFFSET ?";
  params.push(pageSize, (page - 1) * pageSize);

  const list = db.prepare(sql).all(...params);
  return { list, total, page, pageSize };
}

function getUserById(id) {
  return db.prepare("SELECT * FROM users WHERE id = ?").get(id);
}

function createUser({ name, phone, role }) {
  if (!name) throw new Error("姓名不能为空");
  const result = db
    .prepare(
      `
    INSERT INTO users (name, phone, role) VALUES (?, ?, ?)
  `,
    )
    .run(name, phone || null, role || "staff");
  return getUserById(result.lastInsertRowid);
}

function updateUser(
  id,
  { name, phone, role, isBlocked, isPriority, priorityType },
) {
  const user = getUserById(id);
  if (!user) throw new Error("用户不存在");

  const updates = [];
  const params = [];

  if (name !== undefined) {
    updates.push("name = ?");
    params.push(name);
  }
  if (phone !== undefined) {
    updates.push("phone = ?");
    params.push(phone);
  }
  if (role !== undefined) {
    updates.push("role = ?");
    params.push(role);
  }
  if (isBlocked !== undefined) {
    updates.push("is_blocked = ?");
    params.push(isBlocked ? 1 : 0);
  }
  if (isPriority !== undefined) {
    updates.push("is_priority = ?");
    params.push(isPriority ? 1 : 0);
  }
  if (priorityType !== undefined) {
    updates.push("priority_type = ?");
    params.push(priorityType || null);
  }

  if (updates.length === 0) return user;

  updates.push("updated_at = datetime('now', 'localtime')");
  params.push(id);
  db.prepare(`UPDATE users SET ${updates.join(", ")} WHERE id = ?`).run(
    ...params,
  );
  return getUserById(id);
}

function resetMissedCount(id) {
  const user = getUserById(id);
  if (!user) throw new Error("用户不存在");
  db.prepare(
    "UPDATE users SET missed_count = 0, is_blocked = 0, updated_at = datetime('now', 'localtime') WHERE id = ?",
  ).run(id);
  return getUserById(id);
}

module.exports = {
  listUsers,
  getUserById,
  createUser,
  updateUser,
  resetMissedCount,
};
