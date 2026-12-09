import type { SampleQcGraphs } from "@/features/projects/api/projects.api";

/** Minimal QC-graphs payload for a not-yet-imported sample (shape from ecopart_back). */
export const mockQcGraphs = (name: string): SampleQcGraphs => ({
    sample_id: null,
    sample_name: name,
    instrument_model: "UVP5HD",
    depth_unit: "m",
    visual_qc_status_label: "NOT_IMPORTED",
    image_depth_profile: {
        points: [
            { image_index: 0, image_id: "10", depth_m: 5, is_selected: true },
            { image_index: 1, image_id: "11", depth_m: 10, is_selected: true },
        ],
        filter_first_image: "10",
        filter_last_image: "11",
        total_images: 2,
        selected_images: 2,
    },
    imaged_volume_profile: {
        bin_size_m: 1,
        suggested_scale: "linear",
        series: [{ label: "imaged volume", unit: "L", points: [{ depth_m: 5, value: 1 }, { depth_m: 10, value: 2 }] }],
    },
    particle_lpm_profile: {
        bin_size_m: 1,
        suggested_scale: "log",
        series: [
            { label: "1 px", unit: "count", points: [{ depth_m: 5, value: 3 }] },
            { label: "2 px", unit: "count", points: [{ depth_m: 5, value: 1 }] },
            { label: "3 px", unit: "count", points: [{ depth_m: 5, value: 0 }] },
        ],
    },
    black_profile: null,
    image_filtering: {
        first_image: "10",
        last_image: "99999",
        last_image_used: "11",
        removed_images: { count: 0, percent: 0 },
    },
});
