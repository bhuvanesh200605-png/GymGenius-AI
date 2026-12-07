import { badRequest } from './errors.js';

const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

class Field {
  constructor(type, options = {}) {
    this.type = type;
    this.optional = options.optional !== false;
    this.defaultValue = Object.prototype.hasOwnProperty.call(options, 'default') ? options.default : undefined;
    this.checks = [];
  }

  required() {
    this.optional = false;
    return this;
  }

  optionalField() {
    this.optional = true;
    return this;
  }

  default(value) {
    this.defaultValue = value;
    return this;
  }

  min(n) {
    this.checks.push(['min', n]);
    return this;
  }

  max(n) {
    this.checks.push(['max', n]);
    return this;
  }

  oneOf(values) {
    this.checks.push(['oneOf', values]);
    return this;
  }

  email() {
    this.checks.push(['email']);
    return this;
  }

  date() {
    this.checks.push(['date']);
    return this;
  }

  match(re, message = 'Invalid format') {
    this.checks.push(['match', re, message]);
    return this;
  }

  items(field) {
    this.checks.push(['items', field]);
    return this;
  }

  shape(shape) {
    this.checks.push(['shape', shape]);
    return this;
  }
}

export const v = {
  string: (options) => new Field('string', options),
  number: (options) => new Field('number', options),
  integer: (options) => new Field('integer', options),
  boolean: (options) => new Field('boolean', options),
  date: (options) => new Field('date', options),
  any: (options) => new Field('any', options),
  array: (item, options) => {
    const f = new Field('array', options);
    if (item) f.checks.push(['items', item]);
    return f;
  },
  object: (shape, options) => {
    const f = new Field('object', options);
    f.checks.push(['shape', shape]);
    return f;
  },
};

function coerceScalar(field, value, path, errors) {
  if (field.type === 'string') {
    if (typeof value === 'number' || typeof value === 'boolean') value = String(value);
    if (typeof value !== 'string') {
      errors.push({ path, message: 'Must be text' });
      return undefined;
    }
    let out = value.replace(CONTROL_CHARS, '').trim();
    for (const [name, arg] of field.checks) {
      if (name === 'min' && out.length < arg) errors.push({ path, message: `Must be at least ${arg} characters` });
      if (name === 'max' && out.length > arg) {
        errors.push({ path, message: `Must be at most ${arg} characters` });
        out = out.slice(0, arg);
      }
      if (name === 'email' && !EMAIL_RE.test(out)) errors.push({ path, message: 'Must be a valid email address' });
      if (name === 'oneOf' && !arg.includes(out)) errors.push({ path, message: `Must be one of: ${arg.join(', ')}` });
      if (name === 'match' && !arg.test(out)) errors.push({ path, message: arg.message || 'Invalid format' });
    }
    return out;
  }

  if (field.type === 'number' || field.type === 'integer') {
    if (typeof value === 'string' && value.trim() !== '') value = Number(value);
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      errors.push({ path, message: 'Must be a number' });
      return undefined;
    }
    if (field.type === 'integer' && !Number.isInteger(value)) {
      errors.push({ path, message: 'Must be a whole number' });
      return undefined;
    }
    for (const [name, arg] of field.checks) {
      if (name === 'min' && value < arg) errors.push({ path, message: `Must be at least ${arg}` });
      if (name === 'max' && value > arg) errors.push({ path, message: `Must be at most ${arg}` });
      if (name === 'oneOf' && !arg.includes(value)) errors.push({ path, message: `Must be one of: ${arg.join(', ')}` });
    }
    return value;
  }

  if (field.type === 'boolean') {
    if (typeof value === 'string') {
      if (['true', '1', 'yes', 'on'].includes(value.toLowerCase())) return true;
      if (['false', '0', 'no', 'off'].includes(value.toLowerCase())) return false;
    }
    if (typeof value === 'number') return value !== 0;
    if (typeof value !== 'boolean') {
      errors.push({ path, message: 'Must be true or false' });
      return undefined;
    }
    return value;
  }

  if (field.type === 'date') {
    if (typeof value !== 'string' || !DATE_RE.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) {
      errors.push({ path, message: 'Must be a date in YYYY-MM-DD format' });
      return undefined;
    }
    return value;
  }

  return value;
}

function parseField(field, value, path, errors) {
  if (value === undefined || value === null || value === '') {
    if (field.defaultValue !== undefined) return typeof field.defaultValue === 'function' ? field.defaultValue() : field.defaultValue;
    if (field.optional) return undefined;
    errors.push({ path, message: 'Required' });
    return undefined;
  }

  if (field.type === 'array') {
    if (!Array.isArray(value)) {
      errors.push({ path, message: 'Must be a list' });
      return undefined;
    }
    const itemCheck = field.checks.find(([name]) => name === 'items');
    if (!itemCheck) return value;
    return value.map((item, index) => parseField(itemCheck[1], item, `${path}[${index}]`, errors)).filter((x) => x !== undefined);
  }

  if (field.type === 'object') {
    if (typeof value !== 'object' || Array.isArray(value)) {
      errors.push({ path, message: 'Must be an object' });
      return undefined;
    }
    const shapeCheck = field.checks.find(([name]) => name === 'shape');
    return shapeCheck ? parseShape(shapeCheck[1], value, path, errors) : value;
  }

  return coerceScalar(field, value, path, errors);
}

function parseShape(shape, input, prefix, errors) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    errors.push({ path: prefix || '$', message: 'Must be an object' });
    return {};
  }
  const out = {};
  for (const [key, field] of Object.entries(shape)) {
    const value = parseField(field, input[key], prefix ? `${prefix}.${key}` : key, errors);
    if (value !== undefined) out[key] = value;
  }
  return out;
}

export function parse(schema, input) {
  const errors = [];
  const value = parseShape(schema, input ?? {}, '', errors);
  return { ok: errors.length === 0, value, errors };
}

export function assert(schema, input) {
  const { ok, value, errors } = parse(schema, input);
  if (!ok) throw badRequest('Some fields need attention', errors);
  return value;
}
