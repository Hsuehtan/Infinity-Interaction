// Creating packages and preserving references never grants permission to run them.
export function componentEnabled(scope: 'preview' | 'publish' | 'offline') {
  const configured = process.env['INTERACTION_' + scope.toUpperCase()];
  if (configured !== undefined) return configured === 'true';
  try {
    const origin = new URL(process.env.APP_ORIGIN ?? '');
    return (
      process.env.NODE_ENV !== 'production' && ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)
    );
  } catch {
    return process.env.NODE_ENV === 'test';
  }
}
