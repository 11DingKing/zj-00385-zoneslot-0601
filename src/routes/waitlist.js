const express = require("express");
const router = express.Router();
const waitlistService = require("../services/waitlistService");

router.get("/", (req, res) => {
  try {
    const { zoneId, userId, status, startDate, endDate, page, pageSize } = req.query;
    const result = waitlistService.listWaitlist({
      zoneId: zoneId ? parseInt(zoneId) : undefined,
      userId: userId ? parseInt(userId) : undefined,
      status,
      startDate,
      endDate,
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
    const item = waitlistService.getWaitlistById(parseInt(req.params.id));
    if (!item) return res.status(404).json({ error: "候补记录不存在" });
    res.json({ data: item });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post("/", (req, res) => {
  try {
    const { zoneId, userId, recurringSlotId, startTime, endTime, isPriority, remark } = req.body;

    if (!zoneId || !userId || !startTime || !endTime) {
      return res.status(400).json({ error: "缺少必要参数" });
    }

    const item = waitlistService.addToWaitlist({
      zoneId: parseInt(zoneId),
      userId: parseInt(userId),
      recurringSlotId: recurringSlotId ? parseInt(recurringSlotId) : undefined,
      startTime,
      endTime,
      isPriority: isPriority !== undefined ? isPriority : undefined,
      remark,
    });
    res.json({ data: item });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post("/:id/cancel", (req, res) => {
  try {
    const { userId } = req.body;
    if (!userId) return res.status(400).json({ error: "缺少 userId" });

    const item = waitlistService.removeFromWaitlist(
      parseInt(req.params.id),
      parseInt(userId),
    );
    res.json({ data: item });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post("/:id/convert", (req, res) => {
  try {
    const result = waitlistService.convertWaitlistToBooking(
      parseInt(req.params.id),
    );
    res.json({ data: result });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get("/zone/:zoneId/waiting", (req, res) => {
  try {
    const { startTime, endTime, recurringSlotId } = req.query;
    if (!startTime || !endTime) {
      return res.status(400).json({ error: "缺少 start_time 或 end_time" });
    }

    const list = waitlistService.getWaitingList(
      parseInt(req.params.zoneId),
      startTime,
      endTime,
      recurringSlotId ? parseInt(recurringSlotId) : null,
    );
    res.json({ data: list });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post("/promote", (req, res) => {
  try {
    const { zoneId, startTime, endTime, recurringSlotId, count } = req.body;
    if (!zoneId || !startTime || !endTime) {
      return res.status(400).json({ error: "缺少必要参数" });
    }

    const result = waitlistService.promoteFromWaitlist(
      parseInt(zoneId),
      startTime,
      endTime,
      recurringSlotId ? parseInt(recurringSlotId) : null,
      count ? parseInt(count) : 1,
    );
    res.json({ data: result });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post("/expire-notifications", (req, res) => {
  try {
    const result = waitlistService.expireOldNotifications();
    res.json({ data: result });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post("/cleanup-expired", (req, res) => {
  try {
    const result = waitlistService.cleanupExpiredWaitlist();
    res.json({ data: result });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
