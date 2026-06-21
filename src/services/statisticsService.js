const dayjs = require("dayjs");
const db = require("../db");

function parseTimeToMinutes(timeStr) {
  const [h, m] = timeStr.split(":").map(Number);
  return h * 60 + m;
}

function getZoneUtilization(zoneId, startDate, endDate) {
  const zone = db.prepare("SELECT * FROM zones WHERE id = ?").get(zoneId);
  if (!zone) throw new Error("功能区不存在");

  const start = dayjs(startDate || dayjs().format("YYYY-MM-DD"));
  const end = dayjs(endDate || dayjs().format("YYYY-MM-DD"));

  const bookings = db
    .prepare(
      `
    SELECT * FROM bookings
    WHERE zone_id = ?
      AND status IN ('checked_in', 'completed')
      AND date(start_time) >= date(?)
      AND date(start_time) <= date(?)
  `,
    )
    .all(zoneId, start.format("YYYY-MM-DD"), end.format("YYYY-MM-DD"));

  const days = end.diff(start, "day") + 1;

  const openMinutesPerDay =
    parseTimeToMinutes(zone.open_end) - parseTimeToMinutes(zone.open_start);

  let totalBookedMinutes = 0;
  let uniqueUsers = new Set();
  for (const b of bookings) {
    totalBookedMinutes += dayjs(b.end_time).diff(dayjs(b.start_time), "minute");
    uniqueUsers.add(b.user_id);
  }

  const totalCapacityMinutes = openMinutesPerDay * days * zone.capacity;
  const utilizationRate =
    totalCapacityMinutes > 0
      ? ((totalBookedMinutes / totalCapacityMinutes) * 100).toFixed(2)
      : 0;

  const avgBookingsPerDay = bookings.length / days;
  const avgDurationMinutes =
    bookings.length > 0 ? totalBookedMinutes / bookings.length : 0;

  return {
    zoneId,
    zoneName: zone.name,
    period: {
      start: start.format("YYYY-MM-DD"),
      end: end.format("YYYY-MM-DD"),
    },
    days,
    capacity: zone.capacity,
    openHoursPerDay: `${zone.open_start}-${zone.open_end}`,
    openMinutesPerDay,
    totalBookedMinutes,
    totalCapacityMinutes,
    utilizationRate: parseFloat(utilizationRate),
    bookingCount: bookings.length,
    uniqueUserCount: uniqueUsers.size,
    avgBookingsPerDay: parseFloat(avgBookingsPerDay.toFixed(2)),
    avgDurationMinutes: parseFloat(avgDurationMinutes.toFixed(1)),
  };
}

function getAllZonesUtilization(startDate, endDate) {
  const zones = db.prepare("SELECT * FROM zones WHERE is_active = 1").all();
  return zones.map((z) => getZoneUtilization(z.id, startDate, endDate));
}

function getPeakHours(zoneId, startDate, endDate) {
  const zone = db.prepare("SELECT * FROM zones WHERE id = ?").get(zoneId);
  if (!zone) throw new Error("功能区不存在");

  const start = dayjs(
    startDate || dayjs().subtract(7, "day").format("YYYY-MM-DD"),
  );
  const end = dayjs(endDate || dayjs().format("YYYY-MM-DD"));

  const bookings = db
    .prepare(
      `
    SELECT start_time, end_time FROM bookings
    WHERE zone_id = ?
      AND status IN ('checked_in', 'completed', 'pending')
      AND date(start_time) >= date(?)
      AND date(start_time) <= date(?)
  `,
    )
    .all(zoneId, start.format("YYYY-MM-DD"), end.format("YYYY-MM-DD"));

  const days = end.diff(start, "day") + 1;

  const hourCounts = {};
  for (let h = 6; h <= 22; h++) {
    hourCounts[h] = 0;
  }

  for (const b of bookings) {
    const startH = dayjs(b.start_time).hour();
    const endH = dayjs(b.end_time).hour();
    for (let h = startH; h < endH; h++) {
      if (h >= 6 && h <= 22 && hourCounts[h] !== undefined) {
        hourCounts[h]++;
      }
    }
  }

  const hours = Object.entries(hourCounts)
    .map(([hour, count]) => ({
      hour: parseInt(hour),
      count,
      avgCount: parseFloat((count / days).toFixed(2)),
      utilizationRate: parseFloat(
        ((count / days / zone.capacity) * 100).toFixed(2),
      ),
    }))
    .sort((a, b) => b.utilizationRate - a.utilizationRate);

  const maxUtilization = hours[0]?.utilizationRate || 0;
  const peakHours = hours.filter(
    (h) => h.utilizationRate === maxUtilization && maxUtilization > 0,
  );

  return {
    zoneId,
    zoneName: zone.name,
    capacity: zone.capacity,
    period: {
      start: start.format("YYYY-MM-DD"),
      end: end.format("YYYY-MM-DD"),
    },
    days,
    hourCounts: hours,
    peakHours,
    maxUtilization,
    maxAvgCount: hours[0]?.avgCount || 0,
  };
}

function getOverallMissedRate(startDate, endDate) {
  const start = dayjs(
    startDate || dayjs().subtract(30, "day").format("YYYY-MM-DD"),
  );
  const end = dayjs(endDate || dayjs().format("YYYY-MM-DD"));

  const stats = db
    .prepare(
      `
    SELECT
      SUM(CASE WHEN status = 'missed' THEN 1 ELSE 0 END) as missed_count,
      COUNT(*) as total_count
    FROM bookings
    WHERE date(start_time) >= date(?)
      AND date(start_time) <= date(?)
      AND status IN ('checked_in', 'completed', 'missed')
  `,
    )
    .get(start.format("YYYY-MM-DD"), end.format("YYYY-MM-DD"));

  const missedRate =
    stats.total_count > 0
      ? ((stats.missed_count / stats.total_count) * 100).toFixed(2)
      : 0;

  return {
    period: {
      start: start.format("YYYY-MM-DD"),
      end: end.format("YYYY-MM-DD"),
    },
    totalBookings: stats.total_count,
    missedBookings: stats.missed_count,
    missedRate: parseFloat(missedRate),
  };
}

function getDashboardStats() {
  const today = dayjs().format("YYYY-MM-DD");

  const todayBookings = db
    .prepare(
      `
    SELECT COUNT(*) as cnt FROM bookings
    WHERE date(start_time) = date(?)
  `,
    )
    .get(today).cnt;

  const pendingBookings = db
    .prepare(
      `
    SELECT COUNT(*) as cnt FROM bookings
    WHERE status = 'pending'
  `,
    )
    .get().cnt;

  const checkedInNow = db
    .prepare(
      `
    SELECT COUNT(*) as cnt FROM bookings
    WHERE status = 'checked_in'
      AND datetime('now', 'localtime') BETWEEN start_time AND end_time
  `,
    )
    .get().cnt;

  const totalZones = db
    .prepare("SELECT COUNT(*) as cnt FROM zones WHERE is_active = 1")
    .get().cnt;

  const totalUsers = db.prepare("SELECT COUNT(*) as cnt FROM users").get().cnt;

  const blockedUsers = db
    .prepare("SELECT COUNT(*) as cnt FROM users WHERE is_blocked = 1")
    .get().cnt;

  const overallMissed = getOverallMissedRate();

  return {
    today: todayBookings,
    pending: pendingBookings,
    checkedInNow,
    totalZones,
    totalUsers,
    blockedUsers,
    overallMissedRate: overallMissed.missedRate,
  };
}

function getRecurringSlotsStats(startDate, endDate) {
  const start = dayjs(
    startDate || dayjs().subtract(30, "day").format("YYYY-MM-DD"),
  );
  const end = dayjs(endDate || dayjs().format("YYYY-MM-DD"));

  const slots = db
    .prepare(
      `
    SELECT rs.*, z.name as zone_name
    FROM recurring_slots rs
    JOIN zones z ON rs.zone_id = z.id
    WHERE date(rs.start_date) <= date(?)
      AND date(rs.end_date) >= date(?)
    ORDER BY rs.created_at DESC
  `,
    )
    .all(end.format("YYYY-MM-DD"), start.format("YYYY-MM-DD"));

  const byType = {};
  const byZone = {};
  let totalActiveSlots = 0;
  let totalBookingsFromSlots = 0;

  for (const slot of slots) {
    if (slot.status === "active") totalActiveSlots++;

    byType[slot.type] = byType[slot.type] || { count: 0, slots: [] };
    byType[slot.type].count++;
    byType[slot.type].slots.push({
      id: slot.id,
      name: slot.name,
      zoneName: slot.zone_name,
      dayOfWeek: slot.day_of_week,
      startTime: slot.start_time,
      endTime: slot.end_time,
    });

    byZone[slot.zone_id] = byZone[slot.zone_id] || {
      zoneName: slot.zone_name,
      count: 0,
    };
    byZone[slot.zone_id].count++;

    const slotBookings = db
      .prepare(
        `
      SELECT COUNT(*) as cnt FROM bookings
      WHERE recurring_slot_id = ?
        AND date(start_time) >= date(?)
        AND date(start_time) <= date(?)
        AND status != 'cancelled'
    `,
      )
      .get(slot.id, start.format("YYYY-MM-DD"), end.format("YYYY-MM-DD"));
    totalBookingsFromSlots += slotBookings.cnt;
  }

  return {
    period: {
      start: start.format("YYYY-MM-DD"),
      end: end.format("YYYY-MM-DD"),
    },
    totalSlots: slots.length,
    activeSlots: totalActiveSlots,
    totalBookingsFromSlots,
    byType,
    byZone,
  };
}

function getWaitlistStats(startDate, endDate) {
  const start = dayjs(
    startDate || dayjs().subtract(30, "day").format("YYYY-MM-DD"),
  );
  const end = dayjs(endDate || dayjs().format("YYYY-MM-DD"));

  const sql = `
    SELECT w.*, z.name as zone_name
    FROM booking_waitlist w
    JOIN zones z ON w.zone_id = z.id
    WHERE date(w.created_at) >= date(?)
      AND date(w.created_at) <= date(?)
  `;
  const items = db
    .prepare(sql)
    .all(start.format("YYYY-MM-DD"), end.format("YYYY-MM-DD"));

  const stats = {
    period: {
      start: start.format("YYYY-MM-DD"),
      end: end.format("YYYY-MM-DD"),
    },
    total: items.length,
    waiting: 0,
    notified: 0,
    converted: 0,
    expired: 0,
    cancelled: 0,
    priority: 0,
    regular: 0,
    byZone: {},
    avgWaitTimeMinutes: 0,
    conversionRate: 0,
  };

  let totalWaitMinutes = 0;
  let convertedCount = 0;

  for (const item of items) {
    stats[item.status] = (stats[item.status] || 0) + 1;
    if (item.is_priority) stats.priority++;
    else stats.regular++;

    stats.byZone[item.zone_id] = stats.byZone[item.zone_id] || {
      zoneName: item.zone_name,
      total: 0,
      converted: 0,
    };
    stats.byZone[item.zone_id].total++;

    if (item.status === "converted") {
      stats.byZone[item.zone_id].converted++;
      convertedCount++;
      if (item.notified_at && item.updated_at) {
        totalWaitMinutes += dayjs(item.updated_at).diff(
          dayjs(item.notified_at),
          "minute",
        );
      }
    }
  }

  if (convertedCount > 0) {
    stats.avgWaitTimeMinutes = Math.round(totalWaitMinutes / convertedCount);
  }
  if (items.length > 0) {
    stats.conversionRate = parseFloat(
      ((convertedCount / items.length) * 100).toFixed(2),
    );
  }

  return stats;
}

function getPrioritySlotsStats(startDate, endDate) {
  const start = dayjs(
    startDate || dayjs().subtract(30, "day").format("YYYY-MM-DD"),
  );
  const end = dayjs(endDate || dayjs().format("YYYY-MM-DD"));

  const priorityUsers = db
    .prepare("SELECT COUNT(*) as cnt FROM users WHERE is_priority = 1")
    .get().cnt;

  const bookings = db
    .prepare(
      `
    SELECT * FROM bookings
    WHERE date(start_time) >= date(?)
      AND date(start_time) <= date(?)
      AND status != 'cancelled'
  `,
    )
    .all(start.format("YYYY-MM-DD"), end.format("YYYY-MM-DD"));

  let priorityBookings = 0;
  let regularBookings = 0;
  let prioritySlotsUsed = 0;

  for (const b of bookings) {
    if (b.is_priority) {
      priorityBookings++;
      prioritySlotsUsed++;
    } else {
      regularBookings++;
    }
  }

  const zonesWithPriority = db
    .prepare("SELECT * FROM zones WHERE priority_slots > 0 AND is_active = 1")
    .all();

  return {
    period: {
      start: start.format("YYYY-MM-DD"),
      end: end.format("YYYY-MM-DD"),
    },
    priorityUsers,
    totalBookings: bookings.length,
    priorityBookings,
    regularBookings,
    prioritySlotsUsed,
    prioritySlotsTotal: zonesWithPriority.reduce(
      (sum, z) => sum + z.priority_slots,
      0,
    ),
    zonesWithPriority: zonesWithPriority.map((z) => ({
      id: z.id,
      name: z.name,
      capacity: z.capacity,
      prioritySlots: z.priority_slots,
    })),
    priorityUtilizationRate:
      zonesWithPriority.length > 0
        ? parseFloat(
            (
              (prioritySlotsUsed /
                (zonesWithPriority.reduce(
                  (sum, z) => sum + z.priority_slots,
                  0,
                ) *
                  30)) *
              100
            ).toFixed(2),
          )
        : 0,
  };
}

function getAdvancedDashboardStats() {
  const basic = getDashboardStats();
  const today = dayjs().format("YYYY-MM-DD");

  const recurringActive = db
    .prepare(
      "SELECT COUNT(*) as cnt FROM recurring_slots WHERE status = 'active'",
    )
    .get().cnt;

  const waitlistWaiting = db
    .prepare(
      "SELECT COUNT(*) as cnt FROM booking_waitlist WHERE status = 'waiting'",
    )
    .get().cnt;

  const waitlistNotified = db
    .prepare(
      "SELECT COUNT(*) as cnt FROM booking_waitlist WHERE status = 'notified'",
    )
    .get().cnt;

  const priorityUsers = db
    .prepare("SELECT COUNT(*) as cnt FROM users WHERE is_priority = 1")
    .get().cnt;

  const todayBlocked = db
    .prepare(
      `
    SELECT COUNT(*) as cnt FROM bookings
    WHERE status = 'blocked' AND date(start_time) = date(?)
  `,
    )
    .get(today).cnt;

  const todayUnconfirmed = db
    .prepare(
      `
    SELECT COUNT(*) as cnt FROM bookings
    WHERE status = 'pending' AND confirmed_at IS NULL
      AND date(start_time) = date(?)
  `,
    )
    .get(today).cnt;

  return {
    ...basic,
    recurringActive,
    waitlistWaiting,
    waitlistNotified,
    priorityUsers,
    todayBlocked,
    todayUnconfirmed,
  };
}

module.exports = {
  getZoneUtilization,
  getAllZonesUtilization,
  getPeakHours,
  getOverallMissedRate,
  getDashboardStats,
  getRecurringSlotsStats,
  getWaitlistStats,
  getPrioritySlotsStats,
  getAdvancedDashboardStats,
};
