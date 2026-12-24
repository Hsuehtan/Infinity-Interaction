import { z } from 'zod';

// The local reader validates project identifiers and checks each referenced
// asset. Native interactions can refer to project ids such as 'sea' or '灯塔'.
export const localAssetId = z.string().min(1).max(160);
