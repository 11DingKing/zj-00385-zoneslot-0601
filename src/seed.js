const dayjs = require("dayjs");
const db = require("./db");

const zones = [
  {
    name: "党员活动室",
    type: "activity",
    description: "用于党员学习、组织生活、党建活动等",
    capacity: 30,
    prioritySlots: 5,
    openStart: "08:00",
    openEnd: "20:00",
  },
  {
    name: "技能培训室",
    type: "training",
    description: "家政技能培训、职业技能提升、讲座等",
    capacity: 20,
    prioritySlots: 3,
    openStart: "09:00",
    openEnd: "21:00",
  },
  {
    name: "直播室",
    type: "general",
    description: "网络直播、短视频录制、线上推广",
    capacity: 1,
    prioritySlots: 0,
    openStart: "08:00",
    openEnd: "22:00",
  },
  {
    name: "暖心权益服务中心",
    type: "service",
    description: "权益咨询、心理疏导、帮扶服务",
    capacity: 5,
    prioritySlots: 2,
    openStart: "09:00",
    openEnd: "18:00",
  },
  {
    name: "匠心托育角",
    type: "activity",
    description: "员工子女临时托育、亲子活动",
    capacity: 8,
    prioritySlots: 2,
    openStart: "08:00",
    openEnd: "18:00",
  },
];

const users = [
  { name: "张阿姨", phone: "13800000001", role: "staff", isPriority: 0 },
  {
    name: "李姐",
    phone: "13800000002",
    role: "staff",
    isPriority: 1,
    priorityType: "特殊关爱对象",
  },
  { name: "王师傅", phone: "13800000003", role: "staff", isPriority: 0 },
  {
    name: "赵大姐",
    phone: "13800000004",
    role: "staff",
    isPriority: 1,
    priorityType: "培训班学员",
  },
  { name: "陈运营", phone: "13900000001", role: "admin", isPriority: 0 },
];

function seed() {
  const zoneCount = db.prepare("SELECT COUNT(*) as cnt FROM zones").get().cnt;
  const userCount = db.prepare("SELECT COUNT(*) as cnt FROM users").get().cnt;
  const bookingCount = db
    .prepare("SELECT COUNT(*) as cnt FROM bookings")
    .get().cnt;

  if (zoneCount > 0 || userCount > 0 || bookingCount > 0) {
    console.log("数据库已有数据，跳过种子数据插入");
    return;
  }

  const insertZone = db.prepare(`
    INSERT INTO zones (name, type, description, capacity, priority_slots, open_start, open_end)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const zoneIds = [];
  for (const z of zones) {
    const r = insertZone.run(
      z.name,
      z.type,
      z.description,
      z.capacity,
      z.prioritySlots,
      z.openStart,
      z.openEnd,
    );
    zoneIds.push(r.lastInsertRowid);
    console.log(
      `创建功能区：${z.name}（类型：${z.type}，容量：${z.capacity}，优先名额：${z.prioritySlots}）`,
    );
  }

  const insertUser = db.prepare(`
    INSERT INTO users (name, phone, role, is_priority, priority_type) VALUES (?, ?, ?, ?, ?)
  `);

  const userIds = [];
  for (const u of users) {
    const r = insertUser.run(
      u.name,
      u.phone,
      u.role,
      u.isPriority || 0,
      u.priorityType || null,
    );
    userIds.push(r.lastInsertRowid);
    console.log(
      `创建用户：${u.name}（${u.role === "admin" ? "运营" : "家政人员"}${u.isPriority ? `，${u.priorityType}` : ""}）`,
    );
  }

  const today = dayjs().format("YYYY-MM-DD");
  const insertBooking = db.prepare(`
    INSERT INTO bookings (zone_id, user_id, start_time, end_time, status, checkin_time, remark)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const sampleBookings = [
    {
      zoneIdx: 0,
      userIdx: 0,
      start: "09:00",
      end: "11:00",
      status: "completed",
      checkin: "08:55",
      remark: "党员学习会",
    },
    {
      zoneIdx: 0,
      userIdx: 4,
      start: "14:00",
      end: "16:00",
      status: "pending",
      remark: "组织生活会",
    },
    {
      zoneIdx: 1,
      userIdx: 1,
      start: "10:00",
      end: "12:00",
      status: "checked_in",
      checkin: "09:50",
      remark: "育婴技能培训",
    },
    {
      zoneIdx: 1,
      userIdx: 2,
      start: "14:00",
      end: "17:00",
      status: "pending",
      remark: "家政服务进阶班",
    },
    {
      zoneIdx: 2,
      userIdx: 0,
      start: "10:00",
      end: "11:00",
      status: "completed",
      checkin: "09:58",
      remark: "家政服务直播",
    },
    {
      zoneIdx: 2,
      userIdx: 1,
      start: "14:00",
      end: "15:00",
      status: "checked_in",
      checkin: "13:55",
      remark: "育儿知识直播",
    },
    {
      zoneIdx: 2,
      userIdx: 2,
      start: "16:00",
      end: "17:00",
      status: "pending",
      remark: "收纳技巧分享",
    },
    {
      zoneIdx: 3,
      userIdx: 3,
      start: "10:00",
      end: "11:00",
      status: "completed",
      checkin: "10:05",
      remark: "权益咨询",
    },
    {
      zoneIdx: 3,
      userIdx: 0,
      start: "15:00",
      end: "16:00",
      status: "pending",
      remark: "心理疏导",
    },
    {
      zoneIdx: 4,
      userIdx: 1,
      start: "09:00",
      end: "11:00",
      status: "checked_in",
      checkin: "08:50",
      remark: "临时托育",
    },
    {
      zoneIdx: 4,
      userIdx: 2,
      start: "14:00",
      end: "16:00",
      status: "pending",
      remark: "亲子活动",
    },
    {
      zoneIdx: 1,
      userIdx: 3,
      start: "19:00",
      end: "21:00",
      status: "pending",
      remark: "晚间技能提升课",
    },
  ];

  for (const b of sampleBookings) {
    const startTime = `${today} ${b.start}:00`;
    const endTime = `${today} ${b.end}:00`;
    const checkinTime = b.checkin ? `${today} ${b.checkin}:00` : null;
    insertBooking.run(
      zoneIds[b.zoneIdx],
      userIds[b.userIdx],
      startTime,
      endTime,
      b.status,
      checkinTime,
      b.remark,
    );
    console.log(
      `创建预约：${zones[b.zoneIdx].name} - ${b.start}~${b.end} - ${users[b.userIdx].name} (${b.status})`,
    );
  }

  console.log("\n种子数据插入完成！");
}

const DEMO_REMARK_TAG = "[运营演示]";

function ensureDemoUsers() {
  const existing = db
    .prepare("SELECT phone FROM users WHERE phone LIKE '155%'")
    .all()
    .map((u) => u.phone);
  const insert = db.prepare(
    "INSERT OR IGNORE INTO users (name, phone, role) VALUES (?, ?, 'staff')",
  );
  const pool = [];
  for (let i = 1; i <= 25; i++) {
    const phone = `1550000${String(i).padStart(4, "0")}`;
    if (!existing.includes(phone)) {
      insert.run(`演示用户${i}`, phone);
    }
    pool.push(db.prepare("SELECT id FROM users WHERE phone = ?").get(phone).id);
  }
  return pool;
}

function seedOperationsDemo() {
  const zoneCount = db.prepare("SELECT COUNT(*) as cnt FROM zones").get().cnt;
  if (zoneCount === 0) {
    console.log("未发现功能区，请先执行 npm run seed");
    return;
  }

  const zones = db.prepare("SELECT * FROM zones").all();
  const byName = Object.fromEntries(zones.map((z) => [z.name, z]));
  const live = byName["直播室"];
  const training = byName["技能培训室"];
  const nursery = byName["匠心托育角"];
  const party = byName["党员活动室"];
  const rights = byName["暖心权益服务中心"];
  if (!live || !training || !nursery || !party || !rights) {
    console.log("功能区不全，跳过运营演示数据生成");
    return;
  }

  const deleted = db
    .prepare("DELETE FROM bookings WHERE remark LIKE ?")
    .run(`%${DEMO_REMARK_TAG}%`);
  console.log(`已清理历史运营演示数据：${deleted.changes} 条`);

  const pool = ensureDemoUsers();

  const insertBooking = db.prepare(`
    INSERT INTO bookings (zone_id, user_id, start_time, end_time, status, checkin_time, remark)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const today = dayjs();
  let generated = 0;

  for (let i = 20; i >= 0; i--) {
    const d = today.subtract(i, "day");
    const date = d.format("YYYY-MM-DD");
    const weekday = d.day();
    const isWeekday = weekday >= 1 && weekday <= 5;

    const insert = (zone, sh, eh, status, userIdx) => {
      const start = `${date} ${sh}:00`;
      const end = `${date} ${eh}:00`;
      const checkin =
        status === "checked_in" || status === "completed"
          ? `${date} ${sh}:00`
          : null;
      insertBooking.run(
        zone.id,
        pool[userIdx % pool.length],
        start,
        end,
        status,
        checkin,
        `${DEMO_REMARK_TAG} ${zone.name} ${sh}-${eh}`,
      );
      generated++;
    };

    insert(live, "10:00", "11:00", i < 2 ? "checked_in" : "completed", 0);

    insert(live, "14:00", "15:00", i < 2 ? "checked_in" : "completed", 1);

    const sixteenMissed = i % 5 === 0 || i % 5 === 2;
    insert(live, "16:00", "17:00", sixteenMissed ? "missed" : "completed", 2);

    if (isWeekday) {
      for (let k = 0; k < 18; k++) {
        insert(training, "19:00", "21:00", "completed", k);
      }
      if (i % 3 === 0) {
        insert(training, "19:00", "21:00", "missed", 19);
      }
    }

    const morningNursery = Math.min(8, nursery.capacity);
    for (let k = 0; k < morningNursery; k++) {
      insert(nursery, "09:00", "11:00", "completed", k);
    }
    for (let k = 0; k < 6; k++) {
      insert(
        nursery,
        "14:00",
        "16:00",
        k === 0 && i % 4 === 0 ? "missed" : "completed",
        k + 8,
      );
    }

    if (weekday === 5) {
      for (let k = 0; k < 12; k++) {
        insert(party, "14:00", "17:00", "completed", k);
      }
    }

    for (let k = 0; k < 4; k++) {
      insert(rights, "10:00", "11:00", "completed", k);
    }
    for (let k = 0; k < 2; k++) {
      insert(
        rights,
        "15:00",
        "16:00",
        k === 0 && i % 6 === 0 ? "missed" : "completed",
        k + 4,
      );
    }
  }

  console.log(`运营演示数据生成完成：${generated} 条历史预约（最近21天）`);
}

seed();

if (process.argv.includes("--demo")) {
  seedOperationsDemo();
}
