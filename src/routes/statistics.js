const express = require("express");
const router = express.Router();
const statisticsService = require("../services/statisticsService");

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

module.exports = router;
