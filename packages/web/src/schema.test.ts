import { z } from '@kingdom-party/sdk';
import { expect, test } from 'vitest';
import { defaultsFor, fieldsOf } from './schema.ts';

const config = z.object({
  rounds: z.int().min(1).max(9).default(3).describe('How many rounds'),
  speed: z.number().default(1.5),
  mix: z.enum(['balanced', 'custom']).default('custom').meta({ title: 'Role mix' }),
  showRoles: z.boolean().default(true),
  motto: z.string().max(40).default('Onward'),
  roles: z
    .object({ knights: z.int().default(2), cooks: z.int().default(1) })
    .prefault({ cooks: 4 }),
  words: z.array(z.string()).default(['a']),
});
const fields = fieldsOf(z.toJSONSchema(config, { io: 'input' }));

test('every kind of setting becomes a field', () => {
  expect(fields).toMatchObject([
    { label: 'Rounds', hint: 'How many rounds', kind: 'number', whole: true, min: 1, max: 9 },
    { label: 'Speed', kind: 'number', whole: false, min: undefined, max: undefined },
    { label: 'Role mix', kind: 'choice', options: ['balanced', 'custom'] },
    { label: 'Show roles', kind: 'switch' },
    { label: 'Motto', kind: 'text', maxLength: 40 },
    { label: 'Roles', kind: 'group', fields: [{ label: 'Knights' }, { label: 'Cooks' }] },
    { label: 'Words', kind: 'fixed' },
  ]);
});

test('the form starts from the defaults, and the game accepts them', () => {
  const values = defaultsFor(fields);
  expect(values).toEqual({
    rounds: 3,
    speed: 1.5,
    mix: 'custom',
    showRoles: true,
    motto: 'Onward',
    roles: { knights: 2, cooks: 4 },
  });
  expect(config.parse(values)).toEqual(config.parse({}));
});

test('a setting without a default shows and sends nothing until it is set', () => {
  const optional = z.object({
    mood: z.enum(['calm', 'wild']).optional(),
    loud: z.boolean().optional(),
  });
  const found = fieldsOf(z.toJSONSchema(optional, { io: 'input' }));
  expect(found).toMatchObject([{ options: ['calm', 'wild'], default: undefined }, {}]);
  expect(defaultsFor(found)).toEqual({ loud: false });
});
