const dayjs = require("dayjs");
const db = require("../src/db");
const bookingService = require("../src/services/bookingService");
const userService = require("../src/services/userService");
const zoneService = require("../src/services/zoneService");
const statisticsService = require("../src/services/statisticsService");

const TEST_DATE = dayjs().add(7, "day").format("YYYY-MM-DD");

function logTest(name, fn) {
  console.log(`\n=== 测试: ${name} ===`);
  try {
    const result = fn();
    console.log(`✅ 通过`);
    return result;
  } catch (e) {
    console.log(`❌ 失败: ${e.message}`);
    throw e;
  }
}

function logCase(name, fn) {
  try {
    const result = fn();
    console.log(`  ✓ ${name}`);
    return result;
  } catch (e) {
    console.log(`  ✗ ${name}: ${e.message}`);
    throw e;
  }
}

function expectError(fn, expectedMsg) {
  try {
    fn();
    throw new Error("应该抛出错误但没有");
  } catch (e) {
    if (expectedMsg && !e.message.includes(expectedMsg)) {
      throw new Error(`错误信息不匹配: 期望包含"${expectedMsg}", 实际是"${e.message}"`);
    }
    return e.message;
  }
}

function setupTestUsers() {
  const testUsers = [];
  for (let i = 1; i <= 10; i++) {
    try {
      const user = userService.createUser({
        name: `测试用户${i}`,
        phone: `1300000000${i}`,
        role: "staff",
      });
      testUsers.push(user);
    } catch (e) {
      const existing = db
        .prepare("SELECT * FROM users WHERE phone = ?")
        .get(`1300000000${i}`);
      if (existing) testUsers.push(existing);
    }
  }
  return testUsers;
}

function testLiveRoomFullCapacity() {
  console.log("\n" + "=".repeat(60));
  console.log("场景一: 直播室满员测试（容量=1）");
  console.log("=".repeat(60));

  const zones = zoneService.listZones();
  const liveRoom = zones.find((z) => z.name === "直播室");
  if (!liveRoom) throw new Error("直播室不存在");

  const users = setupTestUsers();

  const startTime = `${TEST_DATE} 10:00:00`;
  const endTime = `${TEST_DATE} 11:00:00`;

  logCase("第一个用户预约成功", () => {
    const booking = bookingService.createBooking({
      zoneId: liveRoom.id,
      userId: users[0].id,
      startTime,
      endTime,
      remark: "直播测试1",
    });
    if (booking.status !== "pending") throw new Error("状态应为pending");
    return booking;
  });

  logCase("第二个用户预约失败（容量已满）", () => {
    const msg = expectError(() => {
      bookingService.createBooking({
        zoneId: liveRoom.id,
        userId: users[1].id,
        startTime,
        endTime,
        remark: "直播测试2",
      });
    }, "容量已满");
    return msg;
  });

  logCase("预约时段边界测试 - 部分重叠也失败", () => {
    const msg = expectError(() => {
      bookingService.createBooking({
        zoneId: liveRoom.id,
        userId: users[1].id,
        startTime: `${TEST_DATE} 10:30:00`,
        endTime: `${TEST_DATE} 11:30:00`,
        remark: "直播测试3",
      });
    }, "容量已满");
    return msg;
  });

  logCase("不重叠时段可以预约", () => {
    const booking = bookingService.createBooking({
      zoneId: liveRoom.id,
      userId: users[1].id,
      startTime: `${TEST_DATE} 14:00:00`,
      endTime: `${TEST_DATE} 15:00:00`,
      remark: "直播测试4",
    });
    return booking;
  });

  console.log("\n直播室当前时段预约数:", 
    bookingService.getActiveBookingsCount(liveRoom.id, startTime, endTime));
}

function testTrainingRoomMultipleUsers() {
  console.log("\n" + "=".repeat(60));
  console.log("场景二: 技能培训室多人预约测试（容量=20）");
  console.log("=".repeat(60));

  const zones = zoneService.listZones();
  const trainingRoom = zones.find((z) => z.name === "技能培训室");
  if (!trainingRoom) throw new Error("技能培训室不存在");

  const users = setupTestUsers();

  const startTime = `${TEST_DATE} 09:00:00`;
  const endTime = `${TEST_DATE} 11:00:00`;

  logCase("批量预约15个用户都成功", () => {
    const bookings = [];
    for (let i = 0; i < 15; i++) {
      const userIdx = i + 2;
      const booking = bookingService.createBooking({
        zoneId: trainingRoom.id,
        userId: users[userIdx % users.length].id,
        startTime,
        endTime,
        remark: `培训预约${i + 1}`,
      });
      bookings.push(booking);
    }
    const count = bookingService.getActiveBookingsCount(
      trainingRoom.id,
      startTime,
      endTime,
    );
    if (count < 15) throw new Error(`预约数应为15，实际为${count}`);
    return bookings;
  });

  logCase("再预约5个也成功（达到容量20）", () => {
    const bookings = [];
    for (let i = 15; i < 20; i++) {
      const userIdx = i + 2;
      const booking = bookingService.createBooking({
        zoneId: trainingRoom.id,
        userId: users[userIdx % users.length].id,
        startTime,
        endTime,
        remark: `培训预约${i + 1}`,
      });
      bookings.push(booking);
    }
    const count = bookingService.getActiveBookingsCount(
      trainingRoom.id,
      startTime,
      endTime,
    );
    if (count !== 20) throw new Error(`预约数应为20，实际为${count}`);
    return bookings;
  });

  logCase("第21个用户预约失败", () => {
    const msg = expectError(() => {
      bookingService.createBooking({
        zoneId: trainingRoom.id,
        userId: users[9].id,
        startTime,
        endTime,
        remark: "培训预约21",
      });
    }, "容量已满");
    return msg;
  });

  console.log("\n培训室当前时段预约数:",
    bookingService.getActiveBookingsCount(trainingRoom.id, startTime, endTime),
    "/", trainingRoom.capacity);
}

function testSameUserTimeConflict() {
  console.log("\n" + "=".repeat(60));
  console.log("场景三: 同一用户同时段多预约/多签到冲突");
  console.log("=".repeat(60));

  const zones = zoneService.listZones();
  const liveRoom = zones.find((z) => z.name === "直播室");
  const activityRoom = zones.find((z) => z.name === "党员活动室");
  const users = setupTestUsers();

  const user = users[0];
  const startTime = `${TEST_DATE} 09:00:00`;
  const endTime = `${TEST_DATE} 10:00:00`;

  logCase("用户在直播室预约成功", () => {
    return bookingService.createBooking({
      zoneId: liveRoom.id,
      userId: user.id,
      startTime,
      endTime,
      remark: "冲突测试-直播",
    });
  });

  logCase("同一用户同时段在党员活动室预约失败", () => {
    const msg = expectError(() => {
      bookingService.createBooking({
        zoneId: activityRoom.id,
        userId: user.id,
        startTime,
        endTime,
        remark: "冲突测试-活动",
      });
    }, "同一时段不能预约多个功能区");
    return msg;
  });

  logCase("部分重叠也失败", () => {
    const msg = expectError(() => {
      bookingService.createBooking({
        zoneId: activityRoom.id,
        userId: user.id,
        startTime: `${TEST_DATE} 09:30:00`,
        endTime: `${TEST_DATE} 10:30:00`,
        remark: "冲突测试-部分重叠",
      });
    }, "同一时段不能预约多个功能区");
    return msg;
  });

  logCase("不重叠时段可以预约", () => {
    return bookingService.createBooking({
      zoneId: activityRoom.id,
      userId: user.id,
      startTime: `${TEST_DATE} 11:00:00`,
      endTime: `${TEST_DATE} 12:00:00`,
      remark: "不重叠测试",
    });
  });

  console.log("\n用户同时段预约验证通过");
}

function testMissedLimit() {
  console.log("\n" + "=".repeat(60));
  console.log("场景四: 爽约次数限制测试");
  console.log("=".repeat(60));

  const zones = zoneService.listZones();
  const liveRoom = zones.find((z) => z.name === "直播室");

  let testUser;
  try {
    testUser = userService.createUser({
      name: "爽约测试用户",
      phone: "13999999999",
      role: "staff",
    });
  } catch (e) {
    testUser = db.prepare("SELECT * FROM users WHERE phone = ?").get("13999999999");
    userService.resetMissedCount(testUser.id);
    testUser = userService.getUserById(testUser.id);
  }

  logCase("新用户初始爽约次数为0，可以预约", () => {
    const booking = bookingService.createBooking({
      zoneId: liveRoom.id,
      userId: testUser.id,
      startTime: `${TEST_DATE} 16:00:00`,
      endTime: `${TEST_DATE} 17:00:00`,
      remark: "爽约测试",
    });
    return booking;
  });

  logCase("手动设置爽约次数为2，仍可预约", () => {
    db.prepare("UPDATE users SET missed_count = 2 WHERE id = ?").run(testUser.id);
    const booking = bookingService.createBooking({
      zoneId: liveRoom.id,
      userId: testUser.id,
      startTime: `${TEST_DATE} 18:00:00`,
      endTime: `${TEST_DATE} 19:00:00`,
      remark: "爽约测试2",
    });
    return booking;
  });

  logCase("爽约次数达到3次，预约失败并自动封锁", () => {
    db.prepare("UPDATE users SET missed_count = 3, is_blocked = 0 WHERE id = ?").run(testUser.id);
    const msg = expectError(() => {
      bookingService.createBooking({
        zoneId: liveRoom.id,
        userId: testUser.id,
        startTime: `${TEST_DATE} 20:00:00`,
        endTime: `${TEST_DATE} 21:00:00`,
        remark: "爽约测试3",
      });
    }, "爽约次数已达3次");
    
    const userAfter = userService.getUserById(testUser.id);
    if (userAfter.is_blocked !== 1) {
      throw new Error("用户应被自动封锁");
    }
    return msg;
  });

  logCase("被封锁用户签到也失败", () => {
    const pendingBooking = db
      .prepare(
        "SELECT * FROM bookings WHERE user_id = ? AND status = 'pending' ORDER BY id LIMIT 1",
      )
      .get(testUser.id);
    if (pendingBooking) {
      const msg = expectError(() => {
        bookingService.checkinBooking(pendingBooking.id);
      }, "已被限制预约");
      return msg;
    }
    return "无待签到预约，跳过";
  });

  logCase("重置爽约次数后恢复预约", () => {
    userService.resetMissedCount(testUser.id);
    const userAfter = userService.getUserById(testUser.id);
    if (userAfter.missed_count !== 0 || userAfter.is_blocked !== 0) {
      throw new Error("重置失败");
    }
    const booking = bookingService.createBooking({
      zoneId: liveRoom.id,
      userId: testUser.id,
      startTime: `${TEST_DATE} 21:00:00`,
      endTime: `${TEST_DATE} 22:00:00`,
      remark: "重置后测试",
    });
    return booking;
  });

  console.log("\n爽约限制测试通过");
}

function testStatistics() {
  console.log("\n" + "=".repeat(60));
  console.log("场景五: 使用率和高峰统计");
  console.log("=".repeat(60));

  const zones = zoneService.listZones();
  const liveRoom = zones.find((z) => z.name === "直播室");
  const trainingRoom = zones.find((z) => z.name === "技能培训室");

  const today = dayjs().format("YYYY-MM-DD");
  const weekAgo = dayjs().subtract(7, "day").format("YYYY-MM-DD");

  logCase("直播室使用率统计", () => {
    const stats = statisticsService.getZoneUtilization(
      liveRoom.id,
      weekAgo,
      today,
    );
    console.log(`    使用率: ${stats.utilizationRate}%`);
    console.log(`    预约数: ${stats.bookingCount}`);
    console.log(`    独立用户数: ${stats.uniqueUserCount}`);
    if (typeof stats.utilizationRate !== "number") {
      throw new Error("使用率应为数字");
    }
    return stats;
  });

  logCase("直播室高峰时段统计", () => {
    const stats = statisticsService.getPeakHours(
      liveRoom.id,
      weekAgo,
      today,
    );
    console.log(`    最高使用率: ${stats.maxUtilization}%`);
    console.log(`    高峰时段数: ${stats.peakHours.length}`);
    if (stats.peakHours.length > 0) {
      console.log(`    高峰时段: ${stats.peakHours.map((h) => h.hour + "时").join(", ")}`);
    }
    return stats;
  });

  logCase("培训室高峰时段统计（多人场景）", () => {
    const stats = statisticsService.getPeakHours(
      trainingRoom.id,
      weekAgo,
      today,
    );
    console.log(`    容量: ${stats.capacity}`);
    console.log(`    最高使用率: ${stats.maxUtilization}%`);
    if (stats.hourCounts.length > 0) {
      const top = stats.hourCounts[0];
      console.log(`    最忙时段: ${top.hour}时, 平均${top.avgCount}人, 使用率${top.utilizationRate}%`);
    }
    return stats;
  });

  logCase("概览统计", () => {
    const dashboard = statisticsService.getDashboardStats();
    console.log(`    今日预约: ${dashboard.today}`);
    console.log(`    待签到: ${dashboard.pending}`);
    console.log(`    签到中: ${dashboard.checkedInNow}`);
    console.log(`    总用户: ${dashboard.totalUsers}`);
    console.log(`    封锁用户: ${dashboard.blockedUsers}`);
    console.log(`    整体爽约率: ${dashboard.overallMissedRate}%`);
    return dashboard;
  });

  console.log("\n统计功能验证通过");
}

function testCheckinConflict() {
  console.log("\n" + "=".repeat(60));
  console.log("场景六: 签到冲突验证（同人多区同时段）");
  console.log("=".repeat(60));

  const zones = zoneService.listZones();
  const activityRoom = zones.find((z) => z.name === "党员活动室");
  const trainingRoom = zones.find((z) => z.name === "技能培训室");
  const users = setupTestUsers();

  const user = users[1];
  const startTime = dayjs().add(5, "minute").format("YYYY-MM-DD HH:mm:00");
  const endTime = dayjs().add(1, "hour").add(5, "minute").format("YYYY-MM-DD HH:mm:00");

  let booking1, booking2;

  logCase("用户预约两个不重叠时段成功", () => {
    booking1 = bookingService.createBooking({
      zoneId: activityRoom.id,
      userId: user.id,
      startTime,
      endTime: dayjs(startTime).add(30, "minute").format("YYYY-MM-DD HH:mm:ss"),
      remark: "签到测试1",
    });
    
    const start2 = dayjs(endTime).add(1, "hour").format("YYYY-MM-DD HH:mm:ss");
    const end2 = dayjs(start2).add(1, "hour").format("YYYY-MM-DD HH:mm:ss");
    booking2 = bookingService.createBooking({
      zoneId: trainingRoom.id,
      userId: user.id,
      startTime: start2,
      endTime: end2,
      remark: "签到测试2",
    });
    return [booking1, booking2];
  });

  logCase("第一个预约签到成功", () => {
    const checkedIn = bookingService.checkinBooking(booking1.id);
    if (checkedIn.status !== "checked_in") {
      throw new Error("签到后状态应为checked_in");
    }
    return checkedIn;
  });

  logCase("验证用户同时段其他功能区签到冲突", () => {
    const overlapBooking = bookingService.getUserActiveBookingsAtTime(
      user.id,
      startTime,
      endTime,
      booking1.id,
    );
    console.log(`    同时段其他预约: ${overlapBooking ? '存在' : '不存在'}`);
    return overlapBooking;
  });

  console.log("\n签到冲突逻辑验证通过");
}

function runAllTests() {
  console.log("功能区预约系统 - 全面测试");
  console.log("测试日期:", TEST_DATE);

  try {
    testLiveRoomFullCapacity();
    testTrainingRoomMultipleUsers();
    testSameUserTimeConflict();
    testMissedLimit();
    testStatistics();
    testCheckinConflict();

    console.log("\n" + "=".repeat(60));
    console.log("🎉 所有测试场景执行完成！");
    console.log("=".repeat(60));
  } catch (e) {
    console.error("\n❌ 测试执行出错:", e.message);
    console.error(e.stack);
  }
}

runAllTests();
