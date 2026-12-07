import { readFileSync } from 'node:fs';
import yaml from 'js-yaml';

/** CloudFormation short-form intrinsics (!Ref, !Sub, !GetAtt, ...) mapped back to their JSON shape. */
const intrinsics = ['Ref', 'GetAtt', 'Sub', 'Join', 'Select', 'Split', 'GetAZs', 'If', 'Equals', 'And', 'Or', 'Not', 'FindInMap',
  'ImportValue', 'Base64', 'Cidr', 'Length', 'ToJsonString', 'Condition'];
const type = (name: string, kind: 'scalar' | 'sequence' | 'mapping') => new yaml.Type(`!${name}`, {
  kind,
  construct: (data: unknown) => {
    if (name === 'Ref') return { Ref: data };
    if (name === 'GetAtt' && typeof data === 'string') {
      const dot = data.indexOf('.');
      return { 'Fn::GetAtt': [data.slice(0, dot), data.slice(dot + 1)] };
    }
    return { [`Fn::${name}`]: data };
  },
});
const schema = yaml.DEFAULT_SCHEMA.extend({
  explicit: intrinsics.flatMap(name => [type(name, 'scalar'), type(name, 'sequence'), type(name, 'mapping')]),
});

/** Load a CloudFormation YAML template as the JSON-shaped object that the tests assert on. */
export function loadTemplate(path: string): any {
  return yaml.load(readFileSync(path, 'utf8'), { schema });
}
