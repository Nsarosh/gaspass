/** Props every screen receives. All data comes through `adapter` — the
 * single seam. `query` is the already-parsed query from the query bar. */
import type { GasPassAdapter } from '../adapter';
import type { ParsedQuery } from '../query';

export interface ScreenProps {
  adapter: GasPassAdapter;
  query: ParsedQuery;
  refreshTick: number;
  /** Bumps when the shell connection axis rechecks/recovers. */
  connectionTick?: number;
}
