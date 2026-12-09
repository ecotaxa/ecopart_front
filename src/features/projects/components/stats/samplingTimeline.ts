/* The geometry of the sampling timeline of the STATS tab: the sample dates grouped into the blocks
 * drawn at the chart width, and the date ticks of its axis. */

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
// 1970-01-01 is a Thursday: weekly ticks start from the following Monday.
const FIRST_MONDAY_MS = 4 * DAY_MS;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Sample dates that fall in touching pixel columns of the chart, drawn as one block. */
export interface SamplingRun {
    first: number;          // ms, the earliest sample date of the block
    last: number;           // ms, the latest
    nb_samples: number;
    x: number;              // px from the left of the plot
    width: number;          // px
}

/**
 * The sorted sample dates (ms) over a plot `width` px wide, from `domainStart` to `domainEnd`,
 * grouped into blocks of touching pixel columns: a block is a period with data at the resolution
 * of the chart, a gap between blocks a period without. A block is at least `minWidth` px wide so
 * that a single sample stays visible.
 */
export function samplingRuns(times: number[], domainStart: number, domainEnd: number, width: number, minWidth = 2): SamplingRun[] {
    const columns = Math.max(1, Math.floor(width));
    const span = domainEnd - domainStart;
    const columnOf = (time: number) => span > 0
        ? Math.min(columns - 1, Math.max(0, Math.floor(((time - domainStart) / span) * columns)))
        : Math.floor(columns / 2);

    const runs: { first: number; last: number; nb_samples: number; firstColumn: number; lastColumn: number }[] = [];
    for (const time of times) {
        const column = columnOf(time);
        const run = runs[runs.length - 1];
        if (run && column <= run.lastColumn + 1) {
            run.last = time;
            run.lastColumn = Math.max(run.lastColumn, column);
            run.nb_samples++;
        } else {
            runs.push({ first: time, last: time, nb_samples: 1, firstColumn: column, lastColumn: column });
        }
    }
    return runs.map(({ first, last, nb_samples, firstColumn, lastColumn }) => {
        const runWidth = Math.min(columns, Math.max(minWidth, lastColumn - firstColumn + 1));
        return { first, last, nb_samples, x: Math.min(firstColumn, columns - runWidth), width: runWidth };
    });
}

export interface TimeTick {
    time: number;           // ms
    label: string;
}

type TimeUnit = "hour" | "day" | "week" | "month" | "year";

const STEPS: { unit: TimeUnit; count: number }[] = [
    { unit: "hour", count: 1 }, { unit: "hour", count: 3 }, { unit: "hour", count: 6 }, { unit: "hour", count: 12 },
    { unit: "day", count: 1 }, { unit: "day", count: 2 }, { unit: "week", count: 1 }, { unit: "week", count: 2 },
    { unit: "month", count: 1 }, { unit: "month", count: 2 }, { unit: "month", count: 3 }, { unit: "month", count: 6 },
    { unit: "year", count: 1 }, { unit: "year", count: 2 }, { unit: "year", count: 5 }, { unit: "year", count: 10 },
    { unit: "year", count: 20 }, { unit: "year", count: 50 }, { unit: "year", count: 100 },
];

const pad = (value: number) => String(value).padStart(2, "0");

function labelOf(time: number, unit: TimeUnit): string {
    const date = new Date(time);
    const month = MONTHS[date.getUTCMonth()];
    const year = date.getUTCFullYear();
    if (unit === "year") return String(year);
    if (unit === "month") return `${month} ${year}`;
    if (unit === "hour") return `${date.getUTCDate()} ${month} ${pad(date.getUTCHours())}:00`;
    return `${date.getUTCDate()} ${month} ${year}`;
}

// The tick dates of one step within [start, end], at most `limit` of them (enough to reject the step).
function ticksOf(start: number, end: number, unit: TimeUnit, count: number, limit: number): number[] {
    const ticks: number[] = [];
    if (unit === "hour" || unit === "day" || unit === "week") {
        const step = count * (unit === "hour" ? HOUR_MS : unit === "day" ? DAY_MS : 7 * DAY_MS);
        const offset = unit === "week" ? FIRST_MONDAY_MS : 0;
        for (let time = Math.ceil((start - offset) / step) * step + offset; time <= end && ticks.length < limit; time += step) ticks.push(time);
        return ticks;
    }
    const first = new Date(start);
    if (unit === "month") {
        let index = first.getUTCFullYear() * 12 + first.getUTCMonth();
        index = Math.ceil(index / count) * count;
        for (; ticks.length < limit; index += count) {
            const time = Date.UTC(Math.floor(index / 12), index % 12, 1);
            if (time > end) break;
            if (time >= start) ticks.push(time);
        }
        return ticks;
    }
    for (let year = Math.ceil(first.getUTCFullYear() / count) * count; ticks.length < limit; year += count) {
        const time = Date.UTC(year, 0, 1);
        if (time > end) break;
        if (time >= start) ticks.push(time);
    }
    return ticks;
}

/**
 * The date ticks of an axis from `start` to `end` (ms): the finest round step (hours, days, weeks,
 * months, years) that gives at most `maxTicks`, each labelled at the precision of its step.
 */
export function timeTicks(start: number, end: number, maxTicks: number): TimeTick[] {
    const limit = Math.max(1, Math.floor(maxTicks));
    for (const { unit, count } of STEPS) {
        const ticks = ticksOf(start, end, unit, count, limit + 1);
        if (ticks.length <= limit) return ticks.map((time) => ({ time, label: labelOf(time, unit) }));
    }
    return [];
}
