const dayjs = require("dayjs");
const db = require("../db");

const SLOT_START = 8;
const SLOT_END = 22;

const PEAK_UTILIZATION_THRESHOLD = 0.9;
const PEAK_FULL_DAY_RATIO = 0.5;
const CHRONIC_FULL_RATIO = 0.8;
const NOSHOW_RATE_THRESHOLD = 0.2;
const NOSHOW_MIN_COUNT = 2;
const REDIRECT_UTILIZATION_MAX = 0.5;

function parseHour(timeStr) {
  const [h] = timeStr.split(":").map(Number);
  return h;
}

function slotLabel(hour) {
  return `${String(hour).padStart(2, "0")}:00`;
}

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function buildSlotRange() {
  const slots = [];
  for (let h = SLOT_START; h < SLOT_END; h++) slots.push(h);
  return slots;
}

function isZoneOpenAt(zone, hour) {
  const openH = parseHour(zone.open_start);
  const closeH = parseHour(zone.open_end);
  return hour >= openH && hour + 1 <= closeH;
}

function overlapsSlot(bStart, bEnd, dateStr, hour) {
  const slotStart = dayjs(`${dateStr} ${String(hour).padStart(2, "0")}:00:00`);
  const slotEnd = slotStart.add(1, "hour");
  return bStart.isBefore(slotEnd) && bEnd.isAfter(slotStart);
}

function getOperationsView({ startDate, endDate } = {}) {
  const end = dayjs(endDate || dayjs());
  const start = dayjs(startDate || dayjs().subtract(20, "day"));
  if (!end.isAfter(start) && !end.isSame(start, "day")) {
    throw new Error("结束日期不能早于开始日期");
  }
  const realEnd = end.isBefore(start) ? start : end;
  const days = realEnd.diff(start, "day") + 1;

  const startStr = start.format("YYYY-MM-DD");
  const endStr = realEnd.format("YYYY-MM-DD");

  const zones = db
    .prepare("SELECT * FROM zones WHERE is_active = 1 ORDER BY id ASC")
    .all();

  const rawBookings = db
    .prepare(
      `
      SELECT b.*, date(b.start_time) AS bdate
      FROM bookings b
      WHERE date(b.start_time) >= date(?) AND date(b.start_time) <= date(?)
        AND b.status != 'cancelled'
    `,
    )
    .all(startStr, endStr);

  const bookings = rawBookings.map((b) => ({
    ...b,
    _s: dayjs(b.start_time),
    _e: dayjs(b.end_time),
  }));

  const dateList = [];
  for (let i = 0; i < days; i++) {
    dateList.push(start.add(i, "day").format("YYYY-MM-DD"));
  }

  const slots = buildSlotRange();

  const byZoneDate = new Map();
  for (const b of bookings) {
    const key = `${b.zone_id}|${b.bdate}`;
    if (!byZoneDate.has(key)) byZoneDate.set(key, []);
    byZoneDate.get(key).push(b);
  }

  let totalBookings = bookings.length;
  let totalCheckins = 0;
  let totalMissed = 0;

  const zoneRows = zones.map((zone) => {
    let zoneBookings = 0;
    let zoneCheckins = 0;
    let zoneMissed = 0;
    const cells = slots.map((hour) => {
      let cellBookings = 0;
      let cellCheckins = 0;
      let cellMissed = 0;
      let fullDays = 0;
      let daysWithData = 0;
      const isOpen = isZoneOpenAt(zone, hour);
      for (const dateStr of dateList) {
        const dayBookings = (
          byZoneDate.get(`${zone.id}|${dateStr}`) || []
        ).filter((b) => overlapsSlot(b._s, b._e, dateStr, hour));
        if (dayBookings.length > 0) daysWithData++;
        cellBookings += dayBookings.length;
        const arrived = dayBookings.filter(
          (b) => b.status === "checked_in" || b.status === "completed",
        ).length;
        const missed = dayBookings.filter((b) => b.status === "missed").length;
        cellCheckins += arrived;
        cellMissed += missed;
        if (dayBookings.length >= zone.capacity) fullDays++;
      }
      zoneBookings += cellBookings;
      zoneCheckins += cellCheckins;
      zoneMissed += cellMissed;
      const avgOccupancy =
        zone.capacity > 0 && days > 0
          ? cellBookings / (zone.capacity * days)
          : 0;
      const fullDayRatio = days > 0 ? fullDays / days : 0;
      const peak =
        isOpen &&
        (avgOccupancy >= PEAK_UTILIZATION_THRESHOLD ||
          fullDayRatio >= PEAK_FULL_DAY_RATIO);
      const chronicFull = fullDayRatio >= CHRONIC_FULL_RATIO;
      const cellAttended = cellCheckins + cellMissed;
      const cellMissedRate = cellAttended > 0 ? cellMissed / cellAttended : 0;
      const noShowHot =
        cellMissedRate >= NOSHOW_RATE_THRESHOLD &&
        cellMissed >= NOSHOW_MIN_COUNT;
      return {
        slot: hour,
        label: slotLabel(hour),
        isOpen,
        bookings: cellBookings,
        checkins: cellCheckins,
        missed: cellMissed,
        fullDays,
        daysWithData,
        avgOccupancy: round2(avgOccupancy),
        fullDayRatio: round2(fullDayRatio),
        peak,
        chronicFull,
        missedRate: round2(cellMissedRate * 100),
        noShowHot,
      };
    });

    const attended = zoneCheckins + zoneMissed;
    const missedRate = attended > 0 ? zoneMissed / attended : 0;
    const openSlotCount = cells.filter((c) => c.isOpen).length || 1;
    const avgUtilization =
      cells.reduce((sum, c) => sum + (c.isOpen ? c.avgOccupancy : 0), 0) /
      openSlotCount;

    totalCheckins += zoneCheckins;
    totalMissed += zoneMissed;

    return {
      zoneId: zone.id,
      zoneName: zone.name,
      type: zone.type,
      capacity: zone.capacity,
      prioritySlots: zone.priority_slots,
      openStart: zone.open_start,
      openEnd: zone.open_end,
      cells,
      totals: {
        bookings: zoneBookings,
        checkins: zoneCheckins,
        missed: zoneMissed,
        missedRate: round2(missedRate * 100),
        avgUtilization: round2(avgUtilization * 100),
      },
    };
  });

  const dateRows = dateList.map((dateStr) => {
    const cells = slots.map((hour) => {
      let sumCount = 0;
      let sumCapacity = 0;
      let checkins = 0;
      let missed = 0;
      for (const zone of zones) {
        if (!isZoneOpenAt(zone, hour)) continue;
        const dayBookings = (
          byZoneDate.get(`${zone.id}|${dateStr}`) || []
        ).filter((b) => overlapsSlot(b._s, b._e, dateStr, hour));
        sumCount += dayBookings.length;
        sumCapacity += zone.capacity;
        checkins += dayBookings.filter(
          (b) => b.status === "checked_in" || b.status === "completed",
        ).length;
        missed += dayBookings.filter((b) => b.status === "missed").length;
      }
      const occupancy = sumCapacity > 0 ? sumCount / sumCapacity : 0;
      return {
        slot: hour,
        label: slotLabel(hour),
        bookings: sumCount,
        checkins,
        missed,
        occupancy: round2(occupancy),
      };
    });
    return { date: dateStr, weekday: dayjs(dateStr).day(), cells };
  });

  const peakWarnings = [];
  for (const row of zoneRows) {
    for (const cell of row.cells) {
      if (cell.peak && cell.bookings > 0) {
        peakWarnings.push({
          zoneId: row.zoneId,
          zoneName: row.zoneName,
          type: row.type,
          capacity: row.capacity,
          slot: cell.slot,
          slotLabel: cell.label,
          avgOccupancy: cell.avgOccupancy,
          fullDays: cell.fullDays,
          days,
          fullDayRatio: cell.fullDayRatio,
          chronicFull: cell.chronicFull,
          bookings: cell.bookings,
          missed: cell.missed,
        });
      }
    }
  }
  peakWarnings.sort(
    (a, b) =>
      b.fullDayRatio - a.fullDayRatio || b.avgOccupancy - a.avgOccupancy,
  );

  const noShowHotspots = [];
  for (const row of zoneRows) {
    for (const cell of row.cells) {
      if (cell.noShowHot) {
        noShowHotspots.push({
          zoneId: row.zoneId,
          zoneName: row.zoneName,
          slot: cell.slot,
          slotLabel: cell.label,
          arrived: cell.checkins,
          missed: cell.missed,
          missedRate: cell.missedRate,
        });
      }
    }
  }
  noShowHotspots.sort((a, b) => b.missedRate - a.missedRate);

  const suggestions = peakWarnings.map((pw) => {
    const alternatives = [];
    for (const row of zoneRows) {
      if (row.zoneId === pw.zoneId) continue;
      const altCell = row.cells.find((c) => c.slot === pw.slot);
      if (
        altCell &&
        altCell.isOpen &&
        altCell.avgOccupancy < REDIRECT_UTILIZATION_MAX
      ) {
        alternatives.push({
          zoneId: row.zoneId,
          zoneName: row.zoneName,
          type: row.type,
          capacity: row.capacity,
          avgOccupancy: altCell.avgOccupancy,
          availableRatio: round2(1 - altCell.avgOccupancy),
        });
      }
    }
    alternatives.sort((a, b) => a.avgOccupancy - b.avgOccupancy);

    let recommendation;
    let action;
    if (pw.chronicFull) {
      const suggested = pw.capacity === 1 ? 2 : Math.ceil(pw.capacity * 1.5);
      action = "expand";
      recommendation = `长期爆满（${pw.fullDays}/${pw.days}天满员），建议将该时段容量由 ${pw.capacity} 扩容至 ${suggested}${
        alternatives.length > 0
          ? `，或引导至空闲功能区：${alternatives
              .slice(0, 2)
              .map((a) => a.zoneName)
              .join("、")}`
          : ""
      }`;
    } else if (alternatives.length > 0) {
      action = "redirect";
      recommendation = `该时段趋紧（占用率 ${(pw.avgOccupancy * 100).toFixed(0)}%），可引导至同时段较空闲的 ${alternatives[0].zoneName}（占用率 ${(alternatives[0].avgOccupancy * 100).toFixed(0)}%，剩余约 ${(alternatives[0].availableRatio * 100).toFixed(0)}%）`;
    } else {
      action = "expand";
      const suggested = pw.capacity === 1 ? 2 : Math.ceil(pw.capacity * 1.3);
      recommendation = `该时段趋紧且无空闲功能区可承接，建议将容量由 ${pw.capacity} 扩容至 ${suggested}`;
    }

    return {
      zoneId: pw.zoneId,
      zoneName: pw.zoneName,
      slot: pw.slot,
      slotLabel: pw.slotLabel,
      action,
      reason: pw.chronicFull
        ? "长期爆满"
        : `占用率 ${(pw.avgOccupancy * 100).toFixed(0)}%`,
      recommendation,
      alternatives: alternatives.slice(0, 3),
      chronicFull: pw.chronicFull,
      avgOccupancy: pw.avgOccupancy,
    };
  });

  const zoneRanking = [...zoneRows]
    .map((row) => ({
      zoneId: row.zoneId,
      zoneName: row.zoneName,
      type: row.type,
      capacity: row.capacity,
      bookings: row.totals.bookings,
      checkins: row.totals.checkins,
      missed: row.totals.missed,
      missedRate: row.totals.missedRate,
      avgUtilization: row.totals.avgUtilization,
    }))
    .sort(
      (a, b) => b.bookings - a.bookings || b.avgUtilization - a.avgUtilization,
    )
    .map((r, idx) => ({ rank: idx + 1, ...r }));

  const attendedTotal = totalCheckins + totalMissed;
  const overallMissedRate =
    attendedTotal > 0 ? (totalMissed / attendedTotal) * 100 : 0;

  const capacityConfig = zones.map((z) => ({
    id: z.id,
    name: z.name,
    type: z.type,
    capacity: z.capacity,
    prioritySlots: z.priority_slots,
    regularSlots: z.capacity - z.priority_slots,
    openStart: z.open_start,
    openEnd: z.open_end,
  }));

  return {
    period: { start: startStr, end: endStr, days },
    slots: slots.map((h) => ({ hour: h, label: slotLabel(h) })),
    summary: {
      totalBookings,
      totalCheckins,
      totalMissed,
      missedRate: round2(overallMissedRate),
      peakWarningCount: peakWarnings.length,
      noShowHotspotCount: noShowHotspots.length,
      totalZones: zones.length,
      totalCapacity: zones.reduce((sum, z) => sum + z.capacity, 0),
    },
    capacityConfig,
    heatmap: { zoneRows, dateRows },
    zoneRanking,
    peakWarnings,
    noShowHotspots,
    suggestions,
  };
}

module.exports = {
  getOperationsView,
  SLOT_START,
  SLOT_END,
};
