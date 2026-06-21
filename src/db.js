const Database = require("better-sqlite3");
const path = require("path");

const dbPath = path.join(__dirname, "..", "data", "booking.db");
const db = new Database(dbPath);

db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.pragma("busy_timeout = 5000");

function columnExists(tableName, columnName) {
  const result = db.prepare(`PRAGMA table_info(${tableName})`).all();
  return result.some((col) => col.name === columnName);
}

function addColumnIfMissing(tableName, columnName, columnDef) {
  if (!columnExists(tableName, columnName)) {
    try {
      db.prepare(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDef}`).run();
      console.log(`已添加字段: ${tableName}.${columnName}`);
    } catch (e) {
      console.warn(`添加字段失败 ${tableName}.${columnName}:`, e.message);
    }
  }
}

function migrateDatabase() {
  try {
    addColumnIfMissing("users", "is_priority", "INTEGER NOT NULL DEFAULT 0");
    addColumnIfMissing("users", "priority_type", "TEXT");

    addColumnIfMissing("zones", "type", "TEXT NOT NULL DEFAULT 'general'");
    addColumnIfMissing("zones", "priority_slots", "INTEGER NOT NULL DEFAULT 0");

    addColumnIfMissing("bookings", "recurring_slot_id", "INTEGER");
    addColumnIfMissing("bookings", "is_priority", "INTEGER NOT NULL DEFAULT 0");
    addColumnIfMissing("bookings", "confirmed_at", "TEXT");
    addColumnIfMissing("bookings", "reminder_sent", "INTEGER NOT NULL DEFAULT 0");
  } catch (e) {
    console.warn("数据库迁移警告:", e.message);
  }
}

function initDatabase() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT UNIQUE,
      role TEXT NOT NULL DEFAULT 'staff',
      is_priority INTEGER NOT NULL DEFAULT 0,
      priority_type TEXT,
      missed_count INTEGER NOT NULL DEFAULT 0,
      is_blocked INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS zones (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'general',
      description TEXT,
      capacity INTEGER NOT NULL DEFAULT 1,
      priority_slots INTEGER NOT NULL DEFAULT 0,
      open_start TEXT NOT NULL,
      open_end TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS recurring_slots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      zone_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'course',
      day_of_week INTEGER NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      capacity INTEGER NOT NULL DEFAULT 1,
      priority_slots INTEGER NOT NULL DEFAULT 0,
      created_by INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      remark TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (zone_id) REFERENCES zones(id),
      FOREIGN KEY (created_by) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      zone_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      recurring_slot_id INTEGER,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      is_priority INTEGER NOT NULL DEFAULT 0,
      confirmed_at TEXT,
      reminder_sent INTEGER NOT NULL DEFAULT 0,
      checkin_time TEXT,
      remark TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (zone_id) REFERENCES zones(id),
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (recurring_slot_id) REFERENCES recurring_slots(id)
    );

    CREATE TABLE IF NOT EXISTS booking_waitlist (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      zone_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      recurring_slot_id INTEGER,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 1,
      is_priority INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'waiting',
      notified_at TEXT,
      remark TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (zone_id) REFERENCES zones(id),
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (recurring_slot_id) REFERENCES recurring_slots(id)
    );

    CREATE INDEX IF NOT EXISTS idx_bookings_zone_time ON bookings(zone_id, start_time, end_time);
    CREATE INDEX IF NOT EXISTS idx_bookings_user ON bookings(user_id);
    CREATE INDEX IF NOT EXISTS idx_bookings_status ON bookings(status);
    CREATE INDEX IF NOT EXISTS idx_bookings_recurring ON bookings(recurring_slot_id);
    CREATE INDEX IF NOT EXISTS idx_recurring_slots_zone ON recurring_slots(zone_id, day_of_week);
    CREATE INDEX IF NOT EXISTS idx_recurring_slots_status ON recurring_slots(status);
    CREATE INDEX IF NOT EXISTS idx_waitlist_zone_time ON booking_waitlist(zone_id, start_time, end_time);
    CREATE INDEX IF NOT EXISTS idx_waitlist_user ON booking_waitlist(user_id);
    CREATE INDEX IF NOT EXISTS idx_waitlist_status ON booking_waitlist(status);
  `);

  migrateDatabase();
}

initDatabase();

module.exports = db;
