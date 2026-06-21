const dayjs = require("dayjs");
const db = require("../src/db");
const bookingService = require("../src/services/bookingService");
const userService = require("../src/services/userService");
const zoneService = require("../src/services/zoneService");
const recurringSlotService = require("../src/services/recurringSlotService");
const waitlistService = require("../src/services/waitlistService");
const statisticsService = require("../src/services/statisticsService");

const TEST_DATE = dayjs().add(7, "day").format("YYYY-MM-DD");

function cleanupTestData() {
  db.exec("DELETE FROM booking_waitlist");
  db.exec("DELETE FROM bookings WHERE recurring_slot_id IS NOT NULL");
  db.exec("DELETE FROM bookings WHERE user_id IN (SELECT id FROM users WHERE name LIKE '%测试%')");
  db.exec("DELETE FROM recurring_slots");
  db.prepare("UPDATE users SET is_priority = 0, priority_type = NULL WHERE name LIKE '%测试用户%' OR name LIKE '%测试%'").run();
  console.log("已清理测试数据");
}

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
  for (let i = 1; i <= 15; i++) {
    try {
      const user = userService.createUser({
        name: `测试用户${i}`,
        phone: `130000000${i.toString().padStart(2, '0')}`,
        role: "staff",
      });
      testUsers.push(user);
    } catch (e) {
      const existing = db
        .prepare("SELECT * FROM users WHERE phone = ?")
        .get(`130000000${i.toString().padStart(2, '0')}`);
      if (existing) testUsers.push(existing);
    }
  }
  return testUsers;
}

function getAdminUser() {
  const admin = db.prepare("SELECT * FROM users WHERE role = 'admin'").get();
  if (!admin) {
    return userService.createUser({
      name: "测试管理员",
      phone: "13999999999",
      role: "admin",
    });
  }
  return admin;
}

function testRecurringSlots() {
  console.log("\n" + "=".repeat(60));
  console.log("场景一: 周期时段管理（运营按周批量预约）");
  console.log("=".repeat(60));

  const zones = zoneService.listZones();
  const trainingRoom = zones.find((z) => z.name === "技能培训室");
  const activityRoom = zones.find((z) => z.name === "党员活动室");
  const admin = getAdminUser();
  const users = setupTestUsers();

  logCase("创建技能培训室每周三上午的固定课程", () => {
    const slot = recurringSlotService.createRecurringSlot({
      zoneId: trainingRoom.id,
      name: "家政技能基础班",
      type: "course",
      dayOfWeek: 3,
      startTime: "09:00:00",
      endTime: "11:00:00",
      startDate: TEST_DATE,
      endDate: dayjs(TEST_DATE).add(3, "month").format("YYYY-MM-DD"),
      capacity: 20,
      prioritySlots: 3,
      createdBy: admin.id,
      remark: "每周三上午基础技能培训",
    });
    if (!slot || slot.day_of_week !== 3) throw new Error("周期时段创建失败");
    console.log(`    创建成功: ${slot.name}（周三 09:00-11:00）`);
    return slot;
  });

  logCase("创建党员活动室每周五下午的党员活动", () => {
    const slot = recurringSlotService.createRecurringSlot({
      zoneId: activityRoom.id,
      name: "党员学习日",
      type: "party",
      dayOfWeek: 5,
      startTime: "14:00:00",
      endTime: "17:00:00",
      startDate: TEST_DATE,
      endDate: dayjs(TEST_DATE).add(3, "month").format("YYYY-MM-DD"),
      capacity: 30,
      prioritySlots: 5,
      createdBy: admin.id,
      remark: "每周五下午党员学习活动",
    });
    if (!slot || slot.type !== "party") throw new Error("党员活动创建失败");
    console.log(`    创建成功: ${slot.name}（周五 14:00-17:00）`);
    return slot;
  });

  logCase("同功能区同时段冲突创建失败", () => {
    const msg = expectError(() => {
      recurringSlotService.createRecurringSlot({
        zoneId: trainingRoom.id,
        name: "冲突课程",
        type: "course",
        dayOfWeek: 3,
        startTime: "10:00:00",
        endTime: "12:00:00",
        startDate: TEST_DATE,
        endDate: dayjs(TEST_DATE).add(1, "month").format("YYYY-MM-DD"),
        createdBy: admin.id,
      });
    }, "时间冲突");
    console.log(`    正确拦截: ${msg}`);
    return msg;
  });

  logCase("生成未来4周的周期预约占位", () => {
    const slots = recurringSlotService.listRecurringSlots({ status: "active" });
    const result = recurringSlotService.generateBookingsForSlot(
      slots.list[0].id,
      4,
    );
    console.log(`    生成 ${result.generated} 条预约占位记录`);
    if (result.generated < 1) throw new Error("应至少生成1条占位记录");
    return result;
  });

  logCase("查询某日期的被占用时段", () => {
    const nextWed = dayjs(TEST_DATE).day(3).format("YYYY-MM-DD");
    const blocked = recurringSlotService.getBlockedSlotsForZone(
      trainingRoom.id,
      nextWed,
    );
    console.log(`    ${nextWed} 被占用时段数: ${blocked.length}`);
    return blocked;
  });

  console.log("\n周期时段管理测试通过");
}

function testPersonalBookingAvoidsRecurring() {
  console.log("\n" + "=".repeat(60));
  console.log("场景二: 个人预约避开周期占用时段");
  console.log("=".repeat(60));

  const zones = zoneService.listZones();
  const trainingRoom = zones.find((z) => z.name === "技能培训室");
  const users = setupTestUsers();

  const nextWed = dayjs(TEST_DATE).day(3).format("YYYY-MM-DD");
  const conflictStartTime = `${nextWed} 10:00:00`;
  const conflictEndTime = `${nextWed} 11:00:00`;

  logCase("个人预约在周期占用时段内失败", () => {
    const msg = expectError(() => {
      bookingService.createBooking({
        zoneId: trainingRoom.id,
        userId: users[0].id,
        startTime: conflictStartTime,
        endTime: conflictEndTime,
        remark: "测试预约",
        useWaitlist: false,
      });
    }, "已被周期预约");
    console.log(`    正确拦截: ${msg}`);
    return msg;
  });

  logCase("部分重叠也失败", () => {
    const msg = expectError(() => {
      bookingService.createBooking({
        zoneId: trainingRoom.id,
        userId: users[0].id,
        startTime: `${nextWed} 10:30:00`,
        endTime: `${nextWed} 12:00:00`,
        remark: "部分重叠测试",
        useWaitlist: false,
      });
    }, "已被周期预约");
    console.log(`    正确拦截: ${msg}`);
    return msg;
  });

  logCase("非占用时段可以正常预约", () => {
    const nextThu = dayjs(TEST_DATE).day(4).format("YYYY-MM-DD");
    const result = bookingService.createBooking({
      zoneId: trainingRoom.id,
      userId: users[10].id,
      startTime: `${nextThu} 10:00:00`,
      endTime: `${nextThu} 11:00:00`,
      remark: "非占用时段预约",
    });
    if (result.type !== "booking") throw new Error("应返回预约成功");
    console.log(`    预约成功: ${result.message}`);
    return result;
  });

  console.log("\n个人预约避规测试通过");
}

function testPrioritySlots() {
  console.log("\n" + "=".repeat(60));
  console.log("场景三: 优先名额机制（特殊关爱对象/培训班学员）");
  console.log("=".repeat(60));

  const zones = zoneService.listZones();
  const trainingRoom = zones.find((z) => z.name === "技能培训室");
  const users = setupTestUsers();

  let priorityUsers = users.filter((u) => u.is_priority === 1);
  const regularUsers = users.filter((u) => u.is_priority === 0);

  if (priorityUsers.length === 0) {
    const updated = userService.updateUser(regularUsers[0].id, {
      isPriority: true,
      priorityType: "培训班学员",
    });
    priorityUsers.push(updated);
  }

  console.log(`  优先用户数: ${priorityUsers.length}, 普通用户数: ${regularUsers.length}`);
  console.log(`  培训室容量: ${trainingRoom.capacity}, 优先名额: ${trainingRoom.priority_slots}`);

  const testDate = dayjs(TEST_DATE).day(6).format("YYYY-MM-DD");
  const startTime = `${testDate} 14:00:00`;
  const endTime = `${testDate} 17:00:00`;

  logCase("优先用户使用优先名额预约", () => {
    const result = bookingService.createBooking({
      zoneId: trainingRoom.id,
      userId: priorityUsers[0].id,
      startTime,
      endTime,
      remark: "优先用户测试",
    });
    if (result.type !== "booking") throw new Error("预约失败");
    if (result.is_priority !== 1) throw new Error("应标记为优先预约");
    console.log(`    ${result.message}`);
    return result;
  });

  logCase("查询可用名额信息", () => {
    const info = bookingService.getAvailableSlotsInfo(
      trainingRoom.id,
      startTime,
      endTime,
    );
    console.log(`    总容量: ${info.totalCapacity}`);
    console.log(`    优先名额: ${info.prioritySlots}, 已用: ${info.priorityCount}, 剩余: ${info.priorityAvailable}`);
    console.log(`    普通名额: ${info.regularSlots}, 已用: ${info.regularCount}, 剩余: ${info.regularAvailable}`);
    if (info.priorityAvailable !== trainingRoom.priority_slots - 1) {
      throw new Error("优先名额计算错误");
    }
    return info;
  });

  logCase("普通用户预约使用普通名额", () => {
    const result = bookingService.createBooking({
      zoneId: trainingRoom.id,
      userId: regularUsers[1].id,
      startTime,
      endTime,
      remark: "普通用户测试",
    });
    if (result.type !== "booking") throw new Error("预约失败");
    if (result.is_priority !== 0) throw new Error("不应标记为优先预约");
    console.log(`    ${result.message}`);
    return result;
  });

  logCase("设置用户为优先用户（特殊关爱对象）", () => {
    const user = userService.updateUser(regularUsers[1].id, {
      isPriority: true,
      priorityType: "特殊关爱对象",
    });
    if (user.is_priority !== 1) throw new Error("设置优先用户失败");
    console.log(`    已设置 ${user.name} 为${user.priority_type}`);
    return user;
  });

  console.log("\n优先名额机制测试通过");
}

function testWaitlist() {
  console.log("\n" + "=".repeat(60));
  console.log("场景四: 候补队列与释放机制");
  console.log("=".repeat(60));

  const zones = zoneService.listZones();
  const liveRoom = zones.find((z) => z.name === "直播室");
  const users = setupTestUsers();

  const testDate = dayjs(TEST_DATE).day(6).format("YYYY-MM-DD");
  const startTime = `${testDate} 10:00:00`;
  const endTime = `${testDate} 11:00:00`;

  logCase("第一个用户预约成功（容量=1）", () => {
    const result = bookingService.createBooking({
      zoneId: liveRoom.id,
      userId: users[0].id,
      startTime,
      endTime,
      remark: "候补测试1",
    });
    if (result.type !== "booking") throw new Error("预约失败");
    return result;
  });

  logCase("第二个用户自动加入候补", () => {
    const result = bookingService.createBooking({
      zoneId: liveRoom.id,
      userId: users[1].id,
      startTime,
      endTime,
      remark: "候补测试2",
    });
    if (result.type !== "waitlist") throw new Error("应返回候补结果");
    console.log(`    ${result.message}`);
    return result;
  });

  logCase("第三个用户也加入候补，位置2", () => {
    const result = bookingService.createBooking({
      zoneId: liveRoom.id,
      userId: users[2].id,
      startTime,
      endTime,
      remark: "候补测试3",
    });
    if (result.type !== "waitlist") throw new Error("应返回候补结果");
    console.log(`    ${result.message}`);
    return result;
  });

  logCase("优先用户加入候补，排在普通用户前面", () => {
    let priorityUser = users.find((u) => u.is_priority === 1 && u.id !== users[0].id && u.id !== users[1].id && u.id !== users[2].id);
    if (!priorityUser) {
      priorityUser = userService.updateUser(users[4].id, {
        isPriority: true,
        priorityType: "特殊关爱对象",
      });
    }
    const result = bookingService.createBooking({
      zoneId: liveRoom.id,
      userId: priorityUser.id,
      startTime,
      endTime,
      remark: "优先候补测试",
    });
    if (result.type !== "waitlist") throw new Error("应返回候补结果");
    if (result.is_priority !== 1) throw new Error("应标记为优先候补");
    if (result.position !== 2) throw new Error("优先用户应排第2位（已有1位优先用户）");
    console.log(`    ${result.message}（优先候补，位置${result.position}）`);
    return result;
  });

  logCase("第一个用户取消，释放名额给优先候补", () => {
    const booking = db
      .prepare(
        "SELECT * FROM bookings WHERE zone_id = ? AND start_time = ? AND end_time = ? AND status = 'pending'",
      )
      .get(liveRoom.id, startTime, endTime);

    const result = bookingService.cancelBooking(booking.id, booking.user_id);
    console.log(`    取消预约成功`);
    console.log(`    候补通知: ${result.waitlist.message}`);
    if (result.waitlist.promoted.length < 1) throw new Error("应通知候补用户");
    console.log(`    已通知用户: ${result.waitlist.promoted[0].userName}`);
    return result;
  });

  logCase("候补用户转为正式预约", () => {
    const waitlist = waitlistService.listWaitlist({
      zoneId: liveRoom.id,
      status: "notified",
    });
    if (waitlist.list.length === 0) throw new Error("没有已通知的候补");

    const result = waitlistService.convertWaitlistToBooking(
      waitlist.list[0].id,
    );
    console.log(`    候补转正成功，预约ID: ${result.bookingId}`);
    return result;
  });

  console.log("\n候补队列测试通过");
}

function testConfirmationReminders() {
  console.log("\n" + "=".repeat(60));
  console.log("场景五: 预约确认与提醒机制");
  console.log("=".repeat(60));

  const zones = zoneService.listZones();
  const activityRoom = zones.find((z) => z.name === "党员活动室");
  const users = setupTestUsers();

  const startTime = dayjs().add(1, "hour").add(30, "minute").format("YYYY-MM-DD HH:mm:00");
  const endTime = dayjs(startTime).add(1, "hour").format("YYYY-MM-DD HH:mm:ss");

  logCase("创建即将开始的预约", () => {
    const result = bookingService.createBooking({
      zoneId: activityRoom.id,
      userId: users[0].id,
      startTime,
      endTime,
      remark: "确认提醒测试",
    });
    if (result.type !== "booking") throw new Error("预约失败");
    console.log(`    预约成功，开始时间: ${startTime}`);
    return result;
  });

  logCase("手动确认预约", () => {
    const booking = db
      .prepare(
        "SELECT * FROM bookings WHERE user_id = ? AND start_time = ? ORDER BY id DESC LIMIT 1",
      )
      .get(users[0].id, startTime);

    const confirmed = bookingService.confirmBooking(booking.id, users[0].id);
    if (!confirmed.confirmed_at) throw new Error("确认失败");
    console.log(`    确认时间: ${confirmed.confirmed_at}`);
    return confirmed;
  });

  logCase("发送确认提醒（提前2小时）", () => {
    const result = bookingService.sendConfirmationReminders();
    console.log(`    已发送提醒: ${result.reminded} 条`);
    result.bookings.forEach((b) => {
      console.log(`      - ${b.userName}: ${b.message}`);
    });
    return result;
  });

  logCase("自动取消开始前30分钟未确认的预约", () => {
    const unconfirmedBooking = db
      .prepare(
        "SELECT * FROM bookings WHERE status = 'pending' AND confirmed_at IS NULL LIMIT 1",
      )
      .get();

    if (unconfirmedBooking) {
      db
        .prepare(
          "UPDATE bookings SET start_time = datetime('now', 'localtime', '+15 minutes') WHERE id = ?",
        )
        .run(unconfirmedBooking.id);

      const result = bookingService.cancelUnconfirmedBookings();
      console.log(`    已自动取消: ${result.cancelled} 个未确认预约`);
      return result;
    }
    console.log("    无未确认预约，跳过");
    return { cancelled: 0 };
  });

  console.log("\n确认提醒机制测试通过");
}

function testExtendedStatistics() {
  console.log("\n" + "=".repeat(60));
  console.log("场景六: 扩展统计功能");
  console.log("=".repeat(60));

  const today = dayjs().format("YYYY-MM-DD");
  const weekAgo = dayjs().subtract(7, "day").format("YYYY-MM-DD");
  const monthAgo = dayjs().subtract(30, "day").format("YYYY-MM-DD");

  logCase("高级面板统计", () => {
    const stats = statisticsService.getAdvancedDashboardStats();
    console.log(`    今日预约: ${stats.today}`);
    console.log(`    活跃周期时段: ${stats.recurringActive}`);
    console.log(`    待候补: ${stats.waitlistWaiting}`);
    console.log(`    优先用户总数: ${stats.priorityUsers}`);
    console.log(`    今日被周期占用: ${stats.todayBlocked}`);
    console.log(`    今日待确认: ${stats.todayUnconfirmed}`);
    return stats;
  });

  logCase("周期时段统计", () => {
    const stats = statisticsService.getRecurringSlotsStats(monthAgo, today);
    console.log(`    总周期时段: ${stats.totalSlots}`);
    console.log(`    活跃时段: ${stats.activeSlots}`);
    console.log(`    周期预约总数: ${stats.totalBookingsFromSlots}`);
    console.log(`    按类型统计:`, Object.keys(stats.byType).map((k) => `${k}: ${stats.byType[k].count}个`).join(", "));
    return stats;
  });

  logCase("候补统计", () => {
    const stats = statisticsService.getWaitlistStats(monthAgo, today);
    console.log(`    总候补记录: ${stats.total}`);
    console.log(`    待通知: ${stats.waiting}, 已通知: ${stats.notified}`);
    console.log(`    已转正: ${stats.converted}, 已过期: ${stats.expired}`);
    console.log(`    优先候补: ${stats.priority}, 普通候补: ${stats.regular}`);
    console.log(`    转正率: ${stats.conversionRate}%`);
    return stats;
  });

  logCase("优先名额统计", () => {
    const stats = statisticsService.getPrioritySlotsStats(monthAgo, today);
    console.log(`    优先用户总数: ${stats.priorityUsers}`);
    console.log(`    优先预约: ${stats.priorityBookings}, 普通预约: ${stats.regularBookings}`);
    console.log(`    优先名额总容量: ${stats.prioritySlotsTotal}`);
    console.log(`    设优先名额的功能区: ${stats.zonesWithPriority.map((z) => z.name).join(", ")}`);
    return stats;
  });

  logCase("功能区按类型筛选", () => {
    const activityZones = zoneService.listZones({ type: "activity" });
    const trainingZones = zoneService.listZones({ type: "training" });
    console.log(`    活动类功能区: ${activityZones.map((z) => z.name).join(", ")}`);
    console.log(`    培训类功能区: ${trainingZones.map((z) => z.name).join(", ")}`);
    if (activityZones.length === 0 || trainingZones.length === 0) {
      throw new Error("类型筛选失败");
    }
    return { activityZones, trainingZones };
  });

  console.log("\n扩展统计功能测试通过");
}

function runAllExtendedTests() {
  console.log("服务中心预约系统 - 扩展功能全面测试");
  console.log("测试日期:", TEST_DATE);
  console.log("=".repeat(60));

  cleanupTestData();

  try {
    testRecurringSlots();
    testPersonalBookingAvoidsRecurring();
    testPrioritySlots();
    testWaitlist();
    testConfirmationReminders();
    testExtendedStatistics();

    console.log("\n" + "=".repeat(60));
    console.log("🎉 所有扩展功能测试场景执行完成！");
    console.log("=".repeat(60));
  } catch (e) {
    console.error("\n❌ 测试执行出错:", e.message);
    console.error(e.stack);
  }
}

module.exports = { runAllExtendedTests };

if (require.main === module) {
  runAllExtendedTests();
}
