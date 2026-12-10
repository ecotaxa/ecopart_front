import { describe, expect, it } from "vitest";

import type { SampleData } from "../api/projects.api";
import { mockQcGraphs } from "@/test/helpers/qcGraphs.fixtures";
import {
    countQcStatuses,
    filterQcSamples,
    qcSamplesToValidateInBatch,
    stripEmail,
    visualQcStatusOf,
    type VisualQcStatus,
} from "./qcStatus";

const sample = (sample_id: number, sample_name: string, visual_qc_status_label?: string): SampleData =>
    ({ sample_id, sample_name, visual_qc_status_label });

const SAMPLES = [
    sample(1, "st01_d001", "PENDING"),
    sample(2, "st01_d002", "VALIDATED"),
    sample(3, "st02_d001", "REJECTED"),
    sample(4, "st02_d002"),
];

describe("qcStatus", () => {
    it("TC-QTU1: a sample without a status, or with an unknown one, is pending", () => {
        expect(visualQcStatusOf(sample(1, "a"))).toBe("PENDING");
        expect(visualQcStatusOf(sample(1, "a", "NOT_IMPORTED"))).toBe("PENDING");
        expect(visualQcStatusOf(sample(1, "a", "REJECTED"))).toBe("REJECTED");
    });

    it("TC-QTU2: the filters combine the status, the name (any case) and the Data tab selection", () => {
        const names = (list: SampleData[]) => list.map((s) => s.sample_name);
        expect(names(filterQcSamples(SAMPLES, { status: "PENDING", search: "", onlyIds: null }))).toEqual(["st01_d001", "st02_d002"]);
        expect(names(filterQcSamples(SAMPLES, { status: "ALL", search: " ST02 ", onlyIds: null }))).toEqual(["st02_d001", "st02_d002"]);
        expect(names(filterQcSamples(SAMPLES, { status: "ALL", search: "", onlyIds: new Set([2, 3]) }))).toEqual(["st01_d002", "st02_d001"]);
        expect(names(filterQcSamples(SAMPLES, { status: "VALIDATED", search: "", onlyIds: new Set([3]) }))).toEqual([]);
    });

    it("TC-QTU3: the counts per status", () => {
        expect(countQcStatuses(SAMPLES)).toEqual({ ALL: 4, PENDING: 2, VALIDATED: 1, REJECTED: 1 });
    });

    it("TC-QTU4: VALIDATE N REVIEWED takes the pending samples reviewed with their graphs, in list order", () => {
        const statuses = new Map<string, VisualQcStatus>([["a", "PENDING"], ["b", "PENDING"], ["c", "VALIDATED"], ["d", "PENDING"], ["e", "PENDING"]]);
        const graphs = {
            a: { status: "done" as const, graphs: mockQcGraphs("a") },
            b: { status: "error" as const, message: "unreadable" },
            c: { status: "done" as const, graphs: mockQcGraphs("c") },
            d: { status: "done" as const, graphs: mockQcGraphs("d") },
            e: { status: "done" as const, graphs: mockQcGraphs("e") },
        };
        // b only showed an error, c is validated already, e was not reviewed.
        expect(qcSamplesToValidateInBatch(["e", "d", "c", "b", "a"], statuses, graphs, new Set(["a", "b", "c", "d"]))).toEqual(["d", "a"]);
    });

    it("TC-QTU5: the validator keeps its name, without the email", () => {
        expect(stripEmail("Ada Lovelace (ada@example.org)")).toBe("Ada Lovelace");
        expect(stripEmail(null)).toBeNull();
    });
});
