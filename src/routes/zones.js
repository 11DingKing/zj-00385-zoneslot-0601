const express = require("express");
const router = express.Router();
const zoneService = require("../services/zoneService");

router.get("/", (req, res) => {
  try {
    const { isActive } = req.query;
    const zones = zoneService.listZones({
      isActive: isActive !== undefined ? isActive === "true" : undefined,
    });
    res.json({ data: zones });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get("/:id", (req, res) => {
  try {
    const zone = zoneService.getZoneById(parseInt(req.params.id));
    if (!zone) return res.status(404).json({ error: "功能区不存在" });
    res.json({ data: zone });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post("/", (req, res) => {
  try {
    const { name, description, capacity, openStart, openEnd } = req.body;
    const zone = zoneService.createZone({
      name,
      description,
      capacity,
      openStart,
      openEnd,
    });
    res.json({ data: zone });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.put("/:id", (req, res) => {
  try {
    const { name, description, capacity, openStart, openEnd, isActive } =
      req.body;
    const zone = zoneService.updateZone(parseInt(req.params.id), {
      name,
      description,
      capacity,
      openStart,
      openEnd,
      isActive,
    });
    res.json({ data: zone });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete("/:id", (req, res) => {
  try {
    zoneService.deleteZone(parseInt(req.params.id));
    res.json({ data: { success: true } });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
