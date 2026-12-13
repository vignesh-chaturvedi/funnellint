import { versionedFunnel } from './schema.js';

export class PostHogError extends Error {
  override name = 'PostHogError';
}

type Fields = Record<string, unknown>;
type Filters = Map<string, string | number | boolean>;

function object(value: unknown, path: string): Fields {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new PostHogError(`Expected an object at ${path}.`);
  }
  return value as Fields;
}

function named(value: unknown): value is string {
  return typeof value === 'string' && /\S/.test(value);
}

// Allow presentation fields explicitly. A new query option may change which events count.
function only(node: Fields, path: string, keys: string[]) {
  for (const key of Object.keys(node)) {
    if (!keys.includes(key)) {
      const field = /^[a-zA-Z_][a-zA-Z_0-9]{0,63}$/.test(key) ? `.${key}` : '';
      throw new PostHogError(`Unsupported option in ${path}${field}. No funnel was imported.`);
    }
  }
}

function requireDefault(node: Fields, key: string, expected: unknown, path: string) {
  if (node[key] != null && node[key] !== expected) {
    throw new PostHogError(`Unsupported ${path}.${key}. Only the default setting is supported.`);
  }
}

function validateSettings(query: Fields) {
  only(query, 'query', [
    'kind', 'version', 'series', 'properties', 'funnelsFilter', 'breakdownFilter', 'compareFilter',
    'dateRange', 'interval', 'dataColorTheme', 'tags', 'response', 'filterTestAccounts',
    'aggregation_group_type_index', 'samplingFactor', 'modifiers',
  ]);
  requireDefault(query, 'filterTestAccounts', false, 'query');
  requireDefault(query, 'aggregation_group_type_index', null, 'query');
  requireDefault(query, 'samplingFactor', 1, 'query');
  only(object(query.modifiers ?? {}, 'modifiers'), 'modifiers', []);

  const settings = object(query.funnelsFilter ?? {}, 'funnelsFilter');
  only(settings, 'funnelsFilter', [
    'funnelOrderType', 'exclusions', 'funnelWindowInterval', 'funnelWindowIntervalUnit',
    'funnelAggregateByHogQL', 'customAggregationTarget', 'layout', 'funnelVizType',
    'funnelStepReference', 'breakdownAttributionType', 'breakdownAttributionValue',
    'showSummaryOnDashboards', 'binCount', 'hiddenLegendBreakdowns', 'resultCustomizations',
    'goalLines', 'showTrendLines', 'showLegend', 'legendPosition', 'showValuesOnSeries',
    'breakdownSorting', 'showAnnotations', 'annotationsScope', 'chartStyle',
  ]);
  if ((settings.funnelOrderType ?? 'ordered') !== 'ordered') {
    throw new PostHogError('Only ordered funnels are supported. Check funnelsFilter.funnelOrderType.');
  }
  const exclusions = settings.exclusions ?? [];
  if (!Array.isArray(exclusions) || exclusions.length > 0) {
    throw new PostHogError('Funnel exclusions are unsupported.');
  }
  requireDefault(settings, 'funnelWindowInterval', 14, 'funnelsFilter');
  requireDefault(settings, 'funnelWindowIntervalUnit', 'day', 'funnelsFilter');
  requireDefault(settings, 'funnelAggregateByHogQL', null, 'funnelsFilter');
  requireDefault(settings, 'customAggregationTarget', false, 'funnelsFilter');

  const breakdown = object(query.breakdownFilter ?? {}, 'breakdownFilter');
  only(breakdown, 'breakdownFilter', ['breakdown_type', 'breakdown', 'breakdowns']);
  const groups = breakdown.breakdowns ?? [];
  if (breakdown.breakdown != null || !Array.isArray(groups) || groups.length > 0) {
    throw new PostHogError('Funnel breakdowns are unsupported.');
  }
  const compare = object(query.compareFilter ?? {}, 'compareFilter');
  only(compare, 'compareFilter', ['compare', 'compare_to']);
  requireDefault(compare, 'compare', false, 'compareFilter');
}

function addFilters(filters: Filters, input: unknown, path: string, depth = 0) {
  if (depth > 16) throw new PostHogError('Property groups are nested too deeply.');
  if (Array.isArray(input)) {
    for (const [i, item] of input.entries()) {
      addFilters(filters, item, `${path}[${i}]`, depth + 1);
    }
    return;
  }

  const rule = object(input, path);
  if (rule.type === 'AND' || rule.type === 'OR') {
    only(rule, path, ['type', 'values']);
    if (!Array.isArray(rule.values) || (rule.type === 'OR' && rule.values.length > 1)) {
      throw new PostHogError(`Expected a conjunction of event filters at ${path}. OR alternatives are unsupported.`);
    }
    addFilters(filters, rule.values, `${path}.values`, depth + 1);
    return;
  }
  if (rule.type !== 'event' || (rule.operator ?? 'exact') !== 'exact') {
    throw new PostHogError(`Only exact event property filters are supported at ${path}.`);
  }
  only(rule, path, ['type', 'key', 'operator', 'value']);
  if (!named(rule.key) || rule.key === '__proto__') {
    throw new PostHogError(`Invalid event property key at ${path}.`);
  }
  const value = Array.isArray(rule.value) && rule.value.length === 1 ? rule.value[0] : rule.value;
  if (typeof value !== 'string' && typeof value !== 'boolean' &&
      !(typeof value === 'number' && Number.isFinite(value))) {
    throw new PostHogError(`Expected a single string, boolean or number at ${path}.value.`);
  }
  if (filters.has(rule.key) && filters.get(rule.key) !== value) {
    throw new PostHogError(`Conflicting event property filters at ${path}.`);
  }
  filters.set(rule.key, value);
}

export function importPostHogFunnel(input: unknown) {
  const insight = object(input, 'insight');
  const node = object(insight.query ?? insight, 'query');
  const query = node.kind === 'InsightVizNode' ? object(node.source, 'query.source') : node;
  if (query.kind !== 'FunnelsQuery') {
    throw new PostHogError('Expected a saved PostHog insight with a FunnelsQuery.');
  }
  validateSettings(query);
  if (!Array.isArray(query.series) || query.series.length < 2) {
    throw new PostHogError('Expected at least two funnel steps in query.series.');
  }

  const global: Filters = new Map();
  addFilters(global, query.properties ?? [], 'query.properties');
  const steps = query.series.map((item, index) => {
    const path = `step ${index + 1}`;
    const series = object(item, path);
    if (series.kind !== 'EventsNode' || !named(series.event)) {
      throw new PostHogError(`Expected a named EventsNode at ${path}.`);
    }
    only(series, path, [
      'kind', 'version', 'event', 'name', 'custom_name', 'properties', 'fixedProperties',
      'optionalInFunnel', 'math', 'response',
    ]);
    requireDefault(series, 'optionalInFunnel', false, path);
    requireDefault(series, 'math', 'total', path);
    const filters = new Map(global);
    addFilters(filters, series.fixedProperties ?? [], `${path}.fixedProperties`);
    addFilters(filters, series.properties ?? [], `${path}.properties`);
    return filters.size ? { event: series.event, filters: Object.fromEntries(filters) } : { event: series.event };
  });
  const name = [insight.name, insight.derived_name].find(named) ?? steps.map(s => s.event).join(' → ');
  return versionedFunnel.parse({ schemaVersion: 1, name, steps });
}
