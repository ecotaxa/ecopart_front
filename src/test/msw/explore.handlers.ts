import { http, HttpResponse } from 'msw';

import type {
    ExploreEcoTaxaGraphs,
    ExploreEcoTaxaResponse,
    ExploreExportSelection,
    ExploreExportSubset,
    ExploreGraphs,
    ExploreImage,
    ExploreMapSample,
    ExploreProjectOption,
    ExploreProjectRow,
    ExploreSelectionResponse,
    ExploreSelectionSummary,
    GraphDataset,
    PressureClass,
    ProfileSeries,
} from '@/features/explore/types/explore.types';

// ---------------------------------------------------------------------------
// The backend /explore routes: two projects, three depth samples (two of them
// exportable), their summary, EcoTaxa part, images and curves. The handlers
// answer whatever the body, with or without a session, like the backend.
// `ecotaxaHandler(n)` answers a partial EcoTaxa part n times before the complete
// one, like the backend while it reads the statistics from EcoTaxa.
// POST /explore/export-selection answers for the test user, who may export the
// two Tara samples binned but is a member of no exportable project (no archive
// recovery); `memberExportSelection` is the answer for a member of Tara.
// ---------------------------------------------------------------------------

const projects: ExploreProjectOption[] = [
    { project_id: 1, project_title: 'Tara Oceans 2009', nb_samples: 120 },
    { project_id: 2, project_title: 'Green Edge 2016', nb_samples: 45 },
];

const mapSamples: ExploreMapSample[] = [
    {
        sample_id: 101, sample_name: 'tara_001', project_id: 1, project_title: 'Tara Oceans 2009',
        latitude: 43.68, longitude: 7.31, instrument_model: 'UVP5HD', privacy_status: 'public', is_my_project: false,
    },
    {
        sample_id: 102, sample_name: 'tara_002', project_id: 1, project_title: 'Tara Oceans 2009',
        latitude: -12.5, longitude: 45.1, instrument_model: 'UVP5HD', privacy_status: 'public', is_my_project: false,
    },
    {
        sample_id: 201, sample_name: 'ge_001', project_id: 2, project_title: 'Green Edge 2016',
        latitude: 67.48, longitude: -63.79, instrument_model: 'UVP6LP', privacy_status: 'private', is_my_project: true,
    },
];

const manager = { user_name: 'Jane Smith', email: 'jane.smith@example.org' };

const taraRow: ExploreProjectRow = {
    project_id: 1,
    project_title: 'Tara Oceans 2009',
    instrument_model: 'UVP5HD',
    ecotaxa_project_name: 'Tara Oceans UVP5',
    nb_selected_samples: 2,
    nb_samples: 120,
    privacy_status: 'public',
    is_my_project: false,
    contact: manager,
    managers: [manager],
};

const greenEdgeRow: ExploreProjectRow = {
    project_id: 2,
    project_title: 'Green Edge 2016',
    instrument_model: 'UVP6LP',
    ecotaxa_project_name: null,
    nb_selected_samples: 1,
    nb_samples: 45,
    privacy_status: 'private',
    is_my_project: true,
    contact: null,
    managers: [{ user_name: 'John Doe', email: 'john@doe.com' }],
};

/** The classes of maximum pressure the back serves, with these counts. */
function pressureClasses(counts: number[]): PressureClass[] {
    const edges = [0, 50, 200, 500, 1000, 2000];
    return counts.map((nb_profiles, index) => ({ min_pressure: edges[index], max_pressure: edges[index + 1] ?? null, nb_profiles }));
}

const allSummary: ExploreSelectionSummary = {
    counts: { projects: 2, samples: 3, particles: 125_000, images: 4200 },
    sample_types: { depth: 3, time: 0, total: 3 },
    pressure_range: { min: 0, max: 450 },
    size_range: { min: 64, max: 2580 },
    time_range: { start: '2009-09-12T08:30:00.000Z', end: '2016-07-02T21:10:00.000Z' },
    instruments: [{ label: 'UVP5HD', count: 2 }, { label: 'UVP6LP', count: 1 }],
    max_pressure_histogram: [
        { max_pressure: 100, nb_profiles: 0 },
        { max_pressure: 200, nb_profiles: 1 },
        { max_pressure: 300, nb_profiles: 0 },
        { max_pressure: 400, nb_profiles: 1 },
        { max_pressure: 500, nb_profiles: 1 },
    ],
    max_pressure_classes: pressureClasses([0, 1, 2, 0, 0, 0]),
    profiles: [
        { date: '2009-09-12T08:30:00.000Z', latitude: 43.68 },
        { date: '2009-11-03T02:15:00.000Z', latitude: -12.5 },
        { date: '2016-07-02T21:10:00.000Z', latitude: 67.48 },
    ],
};

const exportableSummary: ExploreSelectionSummary = {
    ...allSummary,
    counts: { projects: 1, samples: 2, particles: 80_000, images: 3000 },
    sample_types: { depth: 2, time: 0, total: 2 },
    time_range: { start: '2009-09-12T08:30:00.000Z', end: '2009-11-03T02:15:00.000Z' },
    instruments: [{ label: 'UVP5HD', count: 2 }],
    max_pressure_histogram: [
        { max_pressure: 100, nb_profiles: 0 },
        { max_pressure: 200, nb_profiles: 1 },
        { max_pressure: 300, nb_profiles: 0 },
        { max_pressure: 400, nb_profiles: 1 },
    ],
    max_pressure_classes: pressureClasses([0, 1, 1, 0, 0, 0]),
    profiles: allSummary.profiles.slice(0, 2),
};

const selection: ExploreSelectionResponse = {
    all: { summary: allSummary, projects: [taraRow, greenEdgeRow] },
    exportable: { summary: exportableSummary, projects: [taraRow] },
};

const ecotaxa: ExploreEcoTaxaResponse = {
    all: {
        categories: ['Copepoda', 'Rhizaria', 'detritus'],
        classification: { fully_validated: 66.7, fully_predicted: 33.3, partially_validated: 0, partially_predicted: 0 },
        nb_samples_with_stats: 3,
        partial: false,
        nb_samples_pending: 0,
    },
    exportable: {
        categories: ['Copepoda', 'detritus'],
        classification: { fully_validated: 50, fully_predicted: 50, partially_validated: 0, partially_predicted: 0 },
        nb_samples_with_stats: 2,
        partial: false,
        nb_samples_pending: 0,
    },
};

/** The EcoTaxa part while the statistics of all samples but tara_001 are still being read. */
const partialEcotaxa: ExploreEcoTaxaResponse = {
    all: {
        categories: ['Copepoda'],
        classification: { fully_validated: 100, fully_predicted: 0, partially_validated: 0, partially_predicted: 0 },
        nb_samples_with_stats: 1,
        partial: true,
        nb_samples_pending: 2,
    },
    exportable: {
        categories: ['Copepoda'],
        classification: { fully_validated: 100, fully_predicted: 0, partially_validated: 0, partially_predicted: 0 },
        nb_samples_with_stats: 1,
        partial: true,
        nb_samples_pending: 1,
    },
};

const images: ExploreImage[] = [1001, 1002, 1003, 1004].map((object_id, index) => ({
    object_id,
    image_url: `https://ecotaxa.example.org/vault/${object_id}.jpg`,
    sample_name: index < 2 ? 'tara_001' : 'tara_002',
    depth: 12.5 + index * 40,
    date: null,
}));

/** A depth profile: one value per 5 m bin, from the surface. */
const profile = (sample_id: number, sample_name: string, values: number[]): ProfileSeries => ({
    sample_id,
    sample_name,
    positions: values.map((_value, index) => 2.5 + index * 5),
    values,
});

const REDUCED_KEYS = ['64-128 µm', '128-256 µm'];
const DETAILED_KEYS = ['64-80.6 µm', '80.6-102 µm', '102-128 µm'];

const sizeClasses = (labelOf: (key: string, index: number) => string, scale: number, keys = REDUCED_KEYS): GraphDataset => {
    return {
        keys,
        axis_labels: Object.fromEntries(keys.map((key, index) => [key, labelOf(key, index)])),
        series: Object.fromEntries(keys.map((key, index) => [key, [
            profile(101, 'tara_001', [42, 30, 18, 9].map((value) => (value * scale) / (index + 1))),
            profile(102, 'tara_002', [38, 25, 12, 6].map((value) => (value * scale) / (index + 1))),
        ]])),
    };
};

const graphs: ExploreGraphs = {
    size_classes: 'reduced',
    abundance: sizeClasses((key, index) => `Particle red. class cl${7 + index} (${key}) # l-1`, 1),
    biovolume: sizeClasses((key, index) => `Biovolume red. class bv${7 + index} (${key}) mm3 l-1`, 0.01),
    ctd: {
        keys: ['chloro fluo'],
        axis_labels: { 'chloro fluo': 'CTD chloro fluo [mg chl m-3]' },
        series: {
            'chloro fluo': [
                profile(101, 'tara_001', [0.21, 0.35, 0.28, 0.12]),
                profile(102, 'tara_002', [0.18, 0.4, 0.22, 0.09]),
            ],
        },
    },
    ecotaxa: { keys: [], axis_labels: {}, series: {} },
    warnings: ['1 sample of a private project is not drawn'],
};

/** The graphs with the detailed histogram (`size_classes: 'detailed'`): the 64-128 µm class split in three. */
const detailedGraphs: ExploreGraphs = {
    ...graphs,
    size_classes: 'detailed',
    abundance: sizeClasses((key, index) => `Particle det. class cl${19 + index} (${key}) # l-1`, 1, DETAILED_KEYS),
    biovolume: sizeClasses((key, index) => `Biovolume det. class bv${19 + index} (${key}) mm3 l-1`, 0.01, DETAILED_KEYS),
};

/** POST /explore/graphs/ecotaxa: the concentrations of two categories, as step curves (# m-3). */
const ecotaxaGraphs: ExploreEcoTaxaGraphs = {
    keys: ['Copepoda', 'Appendicularia'],
    axis_labels: { Copepoda: 'Copepoda and children # m-3', Appendicularia: 'Appendicularia and children # m-3' },
    series: {
        Copepoda: [
            { sample_id: 101, sample_name: 'tara_001', positions: [0, 25, 50, 60], values: [1200, 800, 300, 300] },
            { sample_id: 102, sample_name: 'tara_002', positions: [0, 25, 40], values: [900, 400, 400] },
        ],
        Appendicularia: [{ sample_id: 101, sample_name: 'tara_001', positions: [0, 25, 50, 60], values: [150, 0, 40, 40] }],
    },
    warnings: [],
    nb_samples_pending: 0,
};

/** The same while the backend still reads the objects of two samples from EcoTaxa. */
const pendingEcotaxaGraphs: ExploreEcoTaxaGraphs = {
    ...ecotaxaGraphs,
    series: { ...ecotaxaGraphs.series, Copepoda: ecotaxaGraphs.series.Copepoda.slice(0, 1) },
    warnings: ['The objects of 2 samples are being read from EcoTaxa: the curves complete in a moment'],
    nb_samples_pending: 2,
};

/** The two exportable Tara samples: 200 and 400 dbar deep, one with a CTD file, both in EcoTaxa with vignettes. */
const exportSubset: ExploreExportSubset = {
    sample_ids: [101, 102],
    nb_projects: 1,
    nb_depth: 2,
    nb_time: 0,
    depth_extent_dbar: 600,
    instruments: [{ label: 'UVP5HD', count: 2 }],
    nb_ctd: 1,
    nb_ecotaxa: 2,
    nb_with_vignettes: 2,
};

const emptyExportSubset: ExploreExportSubset = {
    sample_ids: [], nb_projects: 0, nb_depth: 0, nb_time: 0, depth_extent_dbar: 0, instruments: [], nb_ctd: 0, nb_ecotaxa: 0, nb_with_vignettes: 0,
};

/** POST /explore/export-selection: the Green Edge sample is left out, its visual QC not done. */
const exportSelection: ExploreExportSelection = {
    nb_samples: 3,
    binned: exportSubset,
    archive: emptyExportSubset,
    left_out: { not_allowed: { nb_samples: 0, projects: [] }, not_validated: { nb_samples: 1 } },
};

/** The same for a member of Tara, who may also recover its files. */
const memberExportSelection: ExploreExportSelection = { ...exportSelection, archive: exportSubset };

/** What the explore handlers answer, for the assertions of the tests. */
export const exploreFixtures = {
    projects, mapSamples, selection, ecotaxa, partialEcotaxa, images, graphs, detailedGraphs, ecotaxaGraphs, pendingEcotaxaGraphs,
    exportSelection, memberExportSelection, emptyExportSubset, taraRow, greenEdgeRow,
};

/** POST /explore/ecotaxa: `partialAnswers` partial EcoTaxa parts, then the complete one. */
export const ecotaxaHandler = (partialAnswers = 0) => {
    let answers = 0;
    return http.post('*/explore/ecotaxa', () => HttpResponse.json(answers++ < partialAnswers ? partialEcotaxa : ecotaxa));
};

/** POST /explore/graphs/ecotaxa: `pendingAnswers` answers with samples still being read, then the complete one. */
export const ecotaxaGraphsHandler = (pendingAnswers = 0) => {
    let answers = 0;
    return http.post('*/explore/graphs/ecotaxa', () => HttpResponse.json(answers++ < pendingAnswers ? pendingEcotaxaGraphs : ecotaxaGraphs));
};

/** The /explore handlers. */
export const createExploreHandlers = () => [
    http.get('*/explore/projects', () => HttpResponse.json({ projects })),
    http.post('*/explore/map', () => HttpResponse.json({ samples: mapSamples })),
    http.post('*/explore/selection', () => HttpResponse.json(selection)),
    http.post('*/explore/export-selection', () => HttpResponse.json(exportSelection)),
    ecotaxaHandler(),
    http.post('*/explore/images', () => HttpResponse.json({ images })),
    ecotaxaGraphsHandler(),
    http.post('*/explore/graphs', async ({ request }) => HttpResponse.json(
        ((await request.json()) as { size_classes?: string }).size_classes === 'detailed' ? detailedGraphs : graphs,
    )),
];
