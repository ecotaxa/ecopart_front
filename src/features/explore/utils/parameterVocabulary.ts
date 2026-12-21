/** A term of the NERC Vocabulary Server (NVS): P02 is a parameter, P03 the group it belongs to. */
export interface VocabularyTerm {
    collection: "P02" | "P03";
    code: string;
    /** Preferred label in NVS, kept verbatim. */
    label: string;
}

export interface ParameterVocabulary {
    parameter: VocabularyTerm;
    group: VocabularyTerm;
}

/** Particles, abundance and biovolume alike. Same term as the README of the binned export (backend `parameter-vocabulary.ts`). */
export const PARTICLE_VOCABULARY: ParameterVocabulary = {
    parameter: { collection: "P02", code: "ABAG", label: "Suspended particulate material aggregates" },
    group: { collection: "P03", code: "G015", label: "Suspended particulate material" },
};

/** Concentrations per EcoTaxa category. */
export const TAXA_VOCABULARY: ParameterVocabulary = {
    parameter: { collection: "P02", code: "ZATX", label: "Zooplankton taxonomy-related abundance per unit volume of the water column" },
    group: { collection: "P03", code: "B070", label: "Biota abundance, biomass and diversity" },
};

export const vocabularyUrn = ({ collection, code }: VocabularyTerm) => `SDN:${collection}::${code}`;

export const vocabularyUrl = ({ collection, code }: VocabularyTerm) => `https://vocab.nerc.ac.uk/collection/${collection}/current/${code}/`;
