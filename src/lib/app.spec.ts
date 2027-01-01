import { describe, expect, it } from 'vitest';
import { APP_MOTTO, APP_NAME } from './app';

describe('app metadata', () => {
	it('exposes the Six Months brand identity', () => {
		expect(APP_NAME).toBe('Six Months');
		expect(APP_MOTTO).toContain('6 months');
	});
});
