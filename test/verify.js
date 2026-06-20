const dayjs = require("dayjs");
const db = require("../src/db");
const bookingService = require("../src/services/bookingService");
const userService = require("../src/services/userService");
const zoneService = require("../src/services/zoneService");
const statisticsService = require("../src/services/statisticsService");

let testUser1, testUser2, testUser3;
let liveRoom, trainingRoom;
const baseDate = dayjs().add(30, "day").startOf("hour");

function init() {
  console.log("=== 初始化测试数据 ===");

  const zones = zoneService.listZones();
  liveRoom = zones.find((z) => z.name === "直播室");
  trainingRoom = zones.find((z) => z.name === "技能培训室");

  try {
    testUser1 = userService.createUser({
      name: "测试用户A",
      phone: "15000000001",
      role: "staff",
    });
  } catch (e) {
    testUser1 = db
      .prepare("SELECT * FROM users WHERE phone = ?")
      .get("15000000001");
  }
  try {
    testUser2 = userService.createUser({
      name: "测试用户B",
      phone: "15000000002",
      role: "staff",
    });
  } catch (e) {
    testUser2 = db
      .prepare("SELECT * FROM users WHERE phone = ?")
      .get("15000000002");
  }
  try {
    testUser3 = userService.createUser({
      name: "测试用户C",
      phone: "15000000003",
      role: "staff",
    });
  } catch (e) {
    testUser3 = db
      .prepare("SELECT * FROM users WHERE phone = ?")
      .get("15000000003");
  }

  console.log("直播室容量:", liveRoom.capacity);
  console.log("培训室容量:", trainingRoom.capacity);
  console.log("测试用户:", testUser1.name, testUser2.name, testUser3.name);
  console.log("测试基准日期:", baseDate.format("YYYY-MM-DD"));
  console.log();
}

function test(name, fn) {
  try {
    fn();
    console.log(`✅ ${name}`);
  } catch (e) {
    console.log(`❌ ${name}: ${e.message}`);
    throw e;
  }
}

function expectThrow(fn, msg) {
  try {
    fn();
    throw new Error("应该抛出错误");
  } catch (e) {
    if (msg && !e.message.includes(msg)) {
      throw new Error(`错误信息不符: 期望"${msg}", 实际"${e.message}"`);
    }
  }
}

function runTests() {
  init();

  console.log("=== 1. 容量控制测试（直播室容量=1）===");
  const t1Start = baseDate
    .hour(10)
    .minute(0)
    .second(0)
    .format("YYYY-MM-DD HH:mm:ss");
  const t1End = baseDate
    .hour(11)
    .minute(0)
    .second(0)
    .format("YYYY-MM-DD HH:mm:ss");

  test("用户1预约直播室成功", () => {
    const b = bookingService.createBooking({
      zoneId: liveRoom.id,
      userId: testUser1.id,
      startTime: t1Start,
      endTime: t1End,
      remark: "测试1",
    });
    if (b.status !== "pending") throw new Error("状态不对");
  });

  test("用户2预约同时段失败（容量满）", () => {
    expectThrow(() => {
      bookingService.createBooking({
        zoneId: liveRoom.id,
        userId: testUser2.id,
        startTime: t1Start,
        endTime: t1End,
        remark: "测试2",
      });
    }, "容量已满");
  });

  test("部分重叠也失败", () => {
    const overlapStart = baseDate
      .hour(10)
      .minute(30)
      .format("YYYY-MM-DD HH:mm:ss");
    const overlapEnd = baseDate
      .hour(11)
      .minute(30)
      .format("YYYY-MM-DD HH:mm:ss");
    expectThrow(() => {
      bookingService.createBooking({
        zoneId: liveRoom.id,
        userId: testUser2.id,
        startTime: overlapStart,
        endTime: overlapEnd,
        remark: "测试3",
      });
    }, "容量已满");
  });

  test("不重叠时段可以预约", () => {
    const s2 = baseDate.hour(14).minute(0).format("YYYY-MM-DD HH:mm:ss");
    const e2 = baseDate.hour(15).minute(0).format("YYYY-MM-DD HH:mm:ss");
    const b = bookingService.createBooking({
      zoneId: liveRoom.id,
      userId: testUser2.id,
      startTime: s2,
      endTime: e2,
      remark: "测试4",
    });
  });

  console.log();
  console.log("=== 2. 同人同时段多区预约限制 ===");
  const t2Start = baseDate.hour(13).minute(0).format("YYYY-MM-DD HH:mm:ss");
  const t2End = baseDate.hour(14).minute(0).format("YYYY-MM-DD HH:mm:ss");

  test("用户3先预约培训室成功", () => {
    bookingService.createBooking({
      zoneId: trainingRoom.id,
      userId: testUser3.id,
      startTime: t2Start,
      endTime: t2End,
      remark: "测试5",
    });
  });

  test("用户3同时段预约直播室失败", () => {
    expectThrow(() => {
      bookingService.createBooking({
        zoneId: liveRoom.id,
        userId: testUser3.id,
        startTime: t2Start,
        endTime: t2End,
        remark: "测试6",
      });
    }, "同一时段不能预约多个功能区");
  });

  console.log();
  console.log("=== 3. 培训室多人容量测试（容量=20）===");
  const t3Start = baseDate.hour(15).minute(0).format("YYYY-MM-DD HH:mm:ss");
  const t3End = baseDate.hour(17).minute(0).format("YYYY-MM-DD HH:mm:ss");

  test("批量预约20人成功（满员）", () => {
    const users = [testUser1, testUser2, testUser3];
    for (let i = 0; i < 20; i++) {
      const user =
        i < 3
          ? users[i]
          : (() => {
              try {
                return userService.createUser({
                  name: `测试用户${i + 10}`,
                  phone: `150000000${i + 10}`,
                  role: "staff",
                });
              } catch (e) {
                return db
                  .prepare("SELECT * FROM users WHERE phone = ?")
                  .get(`150000000${i + 10}`);
              }
            })();
      try {
        bookingService.createBooking({
          zoneId: trainingRoom.id,
          userId: user.id,
          startTime: t3Start,
          endTime: t3End,
          remark: `批量${i}`,
        });
      } catch (e) {
        // 忽略已存在的错误
      }
    }
    const count = bookingService.getActiveBookingsCount(
      trainingRoom.id,
      t3Start,
      t3End,
    );
    if (count !== 20) throw new Error(`预约数应为20，实际为${count}`);
    console.log(
      `   培训室${t3Start.split(" ")[1]}时段预约数: ${count}/${trainingRoom.capacity}`,
    );
  });

  test("第21人预约失败", () => {
    const extraUser = (() => {
      try {
        return userService.createUser({
          name: "额外测试用户",
          phone: "15000000099",
          role: "staff",
        });
      } catch (e) {
        return db
          .prepare("SELECT * FROM users WHERE phone = ?")
          .get("15000000099");
      }
    })();
    expectThrow(() => {
      bookingService.createBooking({
        zoneId: trainingRoom.id,
        userId: extraUser.id,
        startTime: t3Start,
        endTime: t3End,
        remark: "测试超额",
      });
    }, "容量已满");
  });

  console.log();
  console.log("=== 4. 爽约限制测试 ===");
  let missedUser;
  try {
    missedUser = userService.createUser({
      name: "爽约测试",
      phone: "15000000100",
      role: "staff",
    });
  } catch (e) {
    missedUser = db
      .prepare("SELECT * FROM users WHERE phone = ?")
      .get("15000000100");
  }
  userService.resetMissedCount(missedUser.id);
  missedUser = userService.getUserById(missedUser.id);

  test("爽约0次可预约", () => {
    const s = baseDate.hour(18).minute(0).format("YYYY-MM-DD HH:mm:ss");
    const e = baseDate.hour(19).minute(0).format("YYYY-MM-DD HH:mm:ss");
    bookingService.createBooking({
      zoneId: liveRoom.id,
      userId: missedUser.id,
      startTime: s,
      endTime: e,
      remark: "爽约测试1",
    });
  });

  test("爽约3次后预约失败并自动封锁", () => {
    db.prepare(
      "UPDATE users SET missed_count = 3, is_blocked = 0 WHERE id = ?",
    ).run(missedUser.id);
    const s = baseDate.hour(20).minute(0).format("YYYY-MM-DD HH:mm:ss");
    const e = baseDate.hour(21).minute(0).format("YYYY-MM-DD HH:mm:ss");
    expectThrow(() => {
      bookingService.createBooking({
        zoneId: liveRoom.id,
        userId: missedUser.id,
        startTime: s,
        endTime: e,
        remark: "爽约测试2",
      });
    }, "爽约次数已达3次");

    const after = userService.getUserById(missedUser.id);
    if (after.is_blocked !== 1) throw new Error("应自动设置为封锁状态");
    console.log(
      `   用户状态: 爽约${after.missed_count}次, 封锁=${after.is_blocked}`,
    );
  });

  test("被封锁用户签到也失败", () => {
    const pending = db
      .prepare(
        "SELECT * FROM bookings WHERE user_id = ? AND status = 'pending' ORDER BY id LIMIT 1",
      )
      .get(missedUser.id);
    if (pending) {
      expectThrow(() => {
        bookingService.checkinBooking(pending.id);
      }, "已被限制预约");
    }
  });

  test("重置后恢复预约", () => {
    userService.resetMissedCount(missedUser.id);
    const after = userService.getUserById(missedUser.id);
    if (after.missed_count !== 0 || after.is_blocked !== 0)
      throw new Error("重置失败");

    const s = baseDate
      .hour(19)
      .minute(0)
      .second(0)
      .format("YYYY-MM-DD HH:mm:ss");
    const e = baseDate
      .hour(20)
      .minute(0)
      .second(0)
      .format("YYYY-MM-DD HH:mm:ss");
    bookingService.createBooking({
      zoneId: liveRoom.id,
      userId: missedUser.id,
      startTime: s,
      endTime: e,
      remark: "重置后测试",
    });
  });

  console.log();
  console.log("=== 5. 统计功能测试 ===");

  test("使用率统计", () => {
    const stats = statisticsService.getZoneUtilization(
      liveRoom.id,
      dayjs().format("YYYY-MM-DD"),
      baseDate.format("YYYY-MM-DD"),
    );
    console.log(`   直播室使用率: ${stats.utilizationRate}%`);
    console.log(
      `   预约数: ${stats.bookingCount}, 独立用户: ${stats.uniqueUserCount}`,
    );
    console.log(
      `   日均预约: ${stats.avgBookingsPerDay}次, 平均时长: ${stats.avgDurationMinutes}分钟`,
    );
    if (typeof stats.utilizationRate !== "number")
      throw new Error("使用率应为数字");
  });

  test("高峰时段统计", () => {
    const stats = statisticsService.getPeakHours(
      trainingRoom.id,
      dayjs().format("YYYY-MM-DD"),
      baseDate.format("YYYY-MM-DD"),
    );
    console.log(`   培训室容量: ${stats.capacity}`);
    console.log(`   最高使用率: ${stats.maxUtilization}%`);
    console.log(`   高峰时段数: ${stats.peakHours.length}`);
    if (stats.peakHours.length > 0) {
      console.log(
        `   高峰时段: ${stats.peakHours.map((h) => h.hour + "时").join(", ")}`,
      );
    }
    if (stats.hourCounts.length > 0) {
      const top = stats.hourCounts[0];
      console.log(
        `   最忙时段详情: ${top.hour}时, 共${top.count}次, 日均${top.avgCount}人, 使用率${top.utilizationRate}%`,
      );
    }
  });

  test("概览统计", () => {
    const d = statisticsService.getDashboardStats();
    console.log(
      `   今日预约: ${d.today}, 待签到: ${d.pending}, 签到中: ${d.checkedInNow}`,
    );
    console.log(
      `   功能区: ${d.totalZones}个, 用户: ${d.totalUsers}人, 封锁: ${d.blockedUsers}人`,
    );
    console.log(`   整体爽约率: ${d.overallMissedRate}%`);
  });

  console.log();
  console.log("=== 🎉 所有核心功能测试通过！ ===");
}

runTests();
