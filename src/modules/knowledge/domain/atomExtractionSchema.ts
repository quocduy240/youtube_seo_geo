import type {
  AwarenessStage,
  EntityType,
  IntentCluster,
  RelationType,
  SvgTemplateId,
} from '../../../core/geoTypes';

export const VALID_ENTITY_TYPES = new Set<EntityType>([
  'ingredient',
  'symptom',
  'method',
  'concept',
  'product',
  'expert',
  'lifestyle',
]);

export const VALID_INTENTS = new Set<IntentCluster>([
  'thuc_duong',
  'dinh_duong',
  'thao_duoc',
  'loi_song',
  'cau_hoi_thuong_gap',
  'so_sanh',
]);

export const VALID_STAGES = new Set<AwarenessStage>([
  'awareness',
  'education',
  'consideration',
  'action',
]);

export const VALID_SVG_TEMPLATES = new Set<SvgTemplateId>([
  'yin_yang_balance',
  'habit_loop',
  'remedy_protocol',
  'comparison_matrix',
]);

export const VALID_RELATIONS = new Set<RelationType>([
  'mentions',
  'recommends',
  'contrasts',
  'explains',
  'cautions',
]);

export const ATOM_EXTRACTION_SCHEMA = {
  type: 'object',
  properties: {
    entities: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          canonicalName: { type: 'string' },
          entityType: {
            type: 'string',
            enum: ['ingredient', 'symptom', 'method', 'concept', 'product', 'expert', 'lifestyle'],
          },
          aliases: { type: 'array', items: { type: 'string' } },
          summary: { type: 'string' },
        },
        required: ['canonicalName', 'entityType', 'summary'],
      },
    },
    atoms: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          intentCluster: {
            type: 'string',
            enum: [
              'thuc_duong',
              'dinh_duong',
              'thao_duoc',
              'loi_song',
              'cau_hoi_thuong_gap',
              'so_sanh',
            ],
          },
          awarenessStage: {
            type: 'string',
            enum: ['awareness', 'education', 'consideration', 'action'],
          },
          blufAnswer: { type: 'string' },
          actionableSteps: { type: 'array', items: { type: 'string' } },
          evidenceQuote: { type: 'string' },
          startSec: { type: 'number' },
          endSec: { type: 'number' },
          svgTemplate: {
            type: 'string',
            enum: ['yin_yang_balance', 'habit_loop', 'remedy_protocol', 'comparison_matrix'],
          },
          relatedEntityNames: { type: 'array', items: { type: 'string' } },
        },
        required: ['title', 'intentCluster', 'awarenessStage', 'blufAnswer'],
      },
    },
  },
  required: ['entities', 'atoms'],
} as const;
