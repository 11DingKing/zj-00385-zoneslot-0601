const express = require("express");
const router = express.Router();
const recurringSlotService = require("../services/recurringSlotService");

router.get("/", (req, res) => {
  try {
    const { zoneId, dayOfWeek, status, type, startDate, endDate, page, pageSize } = req.query;
    const result = recurringSlotService.listRecurringSlots({
      zoneId: zoneId ? parseInt(zoneId) : undefined,
      dayOfWeek: dayOfWeek !== undefined ? parseInt(dayOfWeek) : undefined,
      status,
      type,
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
    const slot = recurringSlotService.getRecurringSlotById(parseInt(req.params.id));
    if (!slot) return res.status(404).json({ error: "周期时段不存在" });
    res.json({ data: slot });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post("/", (req, res) => {
  try {
    const {
      zoneId, name, type, dayOfWeek, startTime, endTime,
      startDate, endDate, capacity, prioritySlots, createdBy, remark,
    } = req.body;

    if (!zoneId || !name || dayOfWeek === undefined || !startTime || !endTime || !startDate || !endDate || !createdBy) {
      return res.status(400).json({ error: "缺少必要参数" });
    }

    const slot = recurringSlotService.createRecurringSlot({
      zoneId: parseInt(zoneId),
      name,
      type,
      dayOfWeek: parseInt(dayOfWeek),
      startTime,
      endTime,
      startDate,
      endDate,
      capacity: capacity ? parseInt(capacity) : undefined,
      prioritySlots: prioritySlots !== undefined ? parseInt(prioritySlots) : undefined,
      createdBy: parseInt(createdBy),
      remark,
    });
    res.json({ data: slot });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.put("/:id", (req, res) => {
  try {
    const {
      name, type, dayOfWeek, startTime, endTime,
      startDate, endDate, capacity, prioritySlots, status, remark,
    } = req.body;

    const slot = recurringSlotService.updateRecurringSlot(
      parseInt(req.params.id),
      {
        name,
        type,
        dayOfWeek: dayOfWeek !== undefined ? parseInt(dayOfWeek) : undefined,
        startTime,
        endTime,
        startDate,
        endDate,
        capacity: capacity !== undefined ? parseInt(capacity) : undefined,
        prioritySlots: prioritySlots !== undefined ? parseInt(prioritySlots) : undefined,
        status,
        remark,
      },
    );
    res.json({ data: slot });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete("/:id", (req, res) => {
  try {
    recurringSlotService.deleteRecurringSlot(parseInt(req.params.id));
    res.json({ data: { success: true } });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post("/:id/generate", (req, res) => {
  try {
    const { weeks } = req.body;
    const result = recurringSlotService.generateBookingsForSlot(
      parseInt(req.params.id),
      weeks ? parseInt(weeks) : 4,
    );
    res.json({ data: result });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post("/generate-all", (req, res) => {
  try {
    const { weeks } = req.body;
    const results = recurringSlotService.generateAllUpcomingBookings(
      weeks ? parseInt(weeks) : 4,
    );
    res.json({ data: results });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get("/:id/bookings", (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    const bookings = recurringSlotService.getRecurringSlotBookings(
      parseInt(req.params.id),
      startDate,
      endDate,
    );
    res.json({ data: bookings });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get("/zone/:zoneId/blocked", (req, res) => {
  try {
    const { date } = req.query;
    const blocked = recurringSlotService.getBlockedSlotsForZone(
      parseInt(req.params.zoneId),
      date,
    );
    res.json({ data: blocked });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
