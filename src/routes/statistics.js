const express = require("express");
const router = express.Router();
const statisticsService = require("../services/statisticsService");
const operationsService = require("../services/operationsService");

router.get("/dashboard", (req, res) => {
  try {
    const stats = statisticsService.getDashboardStats();
    res.json({ data: stats });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get("/utilization", (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    const stats = statisticsService.getAllZonesUtilization(startDate, endDate);
    res.json({ data: stats });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get("/utilization/:zoneId", (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    const stats = statisticsService.getZoneUtilization(
      parseInt(req.params.zoneId),
      startDate,
      endDate,
    );
    res.json({ data: stats });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get("/peak-hours/:zoneId", (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    const stats = statisticsService.getPeakHours(
      parseInt(req.params.zoneId),
      startDate,
      endDate,
    );
    res.json({ data: stats });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get("/missed-rate", (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    const stats = statisticsService.getOverallMissedRate(startDate, endDate);
    res.json({ data: stats });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get("/dashboard/advanced", (req, res) => {
  try {
    const stats = statisticsService.getAdvancedDashboardStats();
    res.json({ data: stats });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get("/recurring-slots", (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    const stats = statisticsService.getRecurringSlotsStats(startDate, endDate);
    res.json({ data: stats });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get("/waitlist", (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    const stats = statisticsService.getWaitlistStats(startDate, endDate);
    res.json({ data: stats });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get("/priority-slots", (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    const stats = statisticsService.getPrioritySlotsStats(startDate, endDate);
    res.json({ data: stats });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get("/operations-view", (req, res) => {
  try {
    const { startDate, endDate } = req.query;
    const stats = operationsService.getOperationsView({ startDate, endDate });
    res.json({ data: stats });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
