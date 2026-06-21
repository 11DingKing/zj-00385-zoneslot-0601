const express = require("express");
const router = express.Router();
const userService = require("../services/userService");

router.get("/", (req, res) => {
  try {
    const { role, isPriority, page, pageSize } = req.query;
    const result = userService.listUsers({
      role,
      isPriority: isPriority !== undefined ? isPriority === "true" : undefined,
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
    const user = userService.getUserById(parseInt(req.params.id));
    if (!user) return res.status(404).json({ error: "用户不存在" });
    res.json({ data: user });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post("/", (req, res) => {
  try {
    const { name, phone, role } = req.body;
    const user = userService.createUser({ name, phone, role });
    res.json({ data: user });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.put("/:id", (req, res) => {
  try {
    const { name, phone, role, isBlocked, isPriority, priorityType } = req.body;
    const user = userService.updateUser(parseInt(req.params.id), {
      name,
      phone,
      role,
      isBlocked,
      isPriority: isPriority !== undefined ? isPriority : undefined,
      priorityType,
    });
    res.json({ data: user });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post("/:id/reset-missed", (req, res) => {
  try {
    const user = userService.resetMissedCount(parseInt(req.params.id));
    res.json({ data: user });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
