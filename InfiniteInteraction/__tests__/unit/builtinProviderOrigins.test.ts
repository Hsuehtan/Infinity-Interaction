import {describe, expect, it} from 'vitest';
import {tuziProvider} from '../../server/models/adapters/tuzi/provider';
import {providerConfigSchema} from '../../shared/generic/contracts';

describe('bounded builtin provider result origins', () => {
  it('accepts the complete current Tuzi provider configuration', () => {
    expect(providerConfigSchema.parse(tuziProvider)).toEqual(tuziProvider);
  });

  it('accepts up to 64 exact HTTPS origins without changing their values', () => {
    const resultOrigins = Array.from({length: 64}, (_, index) => `https://cdn-${index}.provider.test`);
    expect(providerConfigSchema.parse({...tuziProvider, resultOrigins}).resultOrigins).toEqual(resultOrigins);
  });

  it('rejects a 65th origin at the result origin list boundary', () => {
    const resultOrigins = Array.from({length: 65}, (_, index) => `https://cdn-${index}.provider.test`);
    const result = providerConfigSchema.safeParse({...tuziProvider, resultOrigins});
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({code: 'too_big', maximum: 64, path: ['resultOrigins']}),
    ]));
  });

  it.each([
    {name: 'HTTP', origin: 'http://cdn.provider.test'},
    {name: 'another scheme', origin: 'ftp://cdn.provider.test'},
    {name: 'userinfo', origin: 'https://synthetic-user:synthetic-password@cdn.provider.test'},
    {name: 'a root path', origin: 'https://cdn.provider.test/'},
    {name: 'a file path', origin: 'https://cdn.provider.test/image.png'},
    {name: 'a query', origin: 'https://cdn.provider.test?signature=synthetic'},
    {name: 'a fragment', origin: 'https://cdn.provider.test#fragment'},
  ])('continues to reject $name in a result origin', ({origin}) => {
    const result = providerConfigSchema.safeParse({...tuziProvider, resultOrigins: [origin]});
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues.some(issue => issue.path.join('.') === 'resultOrigins.0')).toBe(true);
  });
});
