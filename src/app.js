const express = require("express");
const cors = require("cors");
const path = require("path");
const db = require("./db");
const bookingService = require("./services/bookingService");
const recurringSlotService = require("./services/recurringSlotService");
const waitlistService = require("./services/waitlistService");

const zonesRouter = require("./routes/zones");
const bookingsRouter = require("./routes/bookings");
const usersRouter = require("./routes/users");
const statisticsRouter = require("./routes/statistics");
const recurringSlotsRouter = require("./routes/recurringSlots");
const waitlistRouter = require("./routes/waitlist");

const app = express();
const PORT = process.env.PORT || 3456;

app.use(cors());
app.use(express.json());

app.use((req, res, next) => {
  console.log(`${new Date().toLocaleString()} - ${req.method} ${req.url}`);
  next();
});

app.get("/api/health", (req, res) => {
  res.json({ status: "ok", message: "服务中心预约系统运行中" });
});

app.use(express.static(path.join(__dirname, "..", "public")));

app.get("/", (req, res) => {
  res.redirect("/operations.html");
});

app.use("/api/zones", zonesRouter);
app.use("/api/bookings", bookingsRouter);
app.use("/api/users", usersRouter);
app.use("/api/statistics", statisticsRouter);
app.use("/api/recurring-slots", recurringSlotsRouter);
app.use("/api/waitlist", waitlistRouter);

app.use((err, req, res, next) => {
  console.error("服务器错误:", err);
  res.status(500).json({ error: "服务器内部错误" });
});

setInterval(() => {
  try {
    bookingService.processMissedBookings();
    bookingService.completeCheckedInBookings();
    bookingService.sendConfirmationReminders();
    bookingService.cancelUnconfirmedBookings();
    waitlistService.expireOldNotifications();
    waitlistService.cleanupExpiredWaitlist();
  } catch (e) {
    console.error("定时任务错误:", e);
  }
}, 60000);

setInterval(() => {
  try {
    recurringSlotService.generateAllUpcomingBookings(4);
  } catch (e) {
    console.error("周期预约生成错误:", e);
  }
}, 3600000);

app.listen(PORT, () => {
  console.log(`服务运行在 http://localhost:${PORT}`);
  console.log(`API 健康检查: http://localhost:${PORT}/api/health`);
});

module.exports = app;
