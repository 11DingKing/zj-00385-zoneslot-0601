const express = require("express");
const router = express.Router();
const bookingService = require("../services/bookingService");

router.post("/", (req, res) => {
  try {
    const { zoneId, userId, startTime, endTime, remark } = req.body;
    if (!zoneId || !userId || !startTime || !endTime) {
      return res.status(400).json({ error: "缺少必要参数" });
    }
    const booking = bookingService.createBooking({
      zoneId,
      userId,
      startTime,
      endTime,
      remark,
    });
    res.json({ data: booking });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get("/", (req, res) => {
  try {
    const { zoneId, userId, status, date, page, pageSize } = req.query;
    const result = bookingService.listBookings({
      zoneId: zoneId ? parseInt(zoneId) : undefined,
      userId: userId ? parseInt(userId) : undefined,
      status,
      date,
      page: page ? parseInt(page) : 1,
      pageSize: pageSize ? parseInt(pageSize) : 20,
    });
    res.json({ data: result });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get("/:id", (req, res) => {
  try {
    const booking = bookingService.getBookingById(parseInt(req.params.id));
    if (!booking) return res.status(404).json({ error: "预约不存在" });
    res.json({ data: booking });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post("/:id/cancel", (req, res) => {
  try {
    const { userId } = req.body;
    if (!userId) return res.status(400).json({ error: "缺少 userId" });
    const booking = bookingService.cancelBooking(
      parseInt(req.params.id),
      parseInt(userId),
    );
    res.json({ data: booking });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post("/:id/checkin", (req, res) => {
  try {
    const booking = bookingService.checkinBooking(parseInt(req.params.id));
    res.json({ data: booking });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post("/process-missed", (req, res) => {
  try {
    const count = bookingService.processMissedBookings();
    res.json({ data: { processed: count } });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post("/:id/confirm", (req, res) => {
  try {
    const { userId } = req.body;
    if (!userId) return res.status(400).json({ error: "缺少 userId" });

    const booking = bookingService.confirmBooking(
      parseInt(req.params.id),
      parseInt(userId),
    );
    res.json({ data: booking });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get("/slots/available", (req, res) => {
  try {
    const { zoneId, startTime, endTime } = req.query;
    if (!zoneId || !startTime || !endTime) {
      return res.status(400).json({ error: "缺少必要参数" });
    }

    const info = bookingService.getAvailableSlotsInfo(
      parseInt(zoneId),
      startTime,
      endTime,
    );
    res.json({ data: info });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post("/send-reminders", (req, res) => {
  try {
    const result = bookingService.sendConfirmationReminders();
    res.json({ data: result });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post("/cancel-unconfirmed", (req, res) => {
  try {
    const result = bookingService.cancelUnconfirmedBookings();
    res.json({ data: result });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
