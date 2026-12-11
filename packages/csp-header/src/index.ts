import { ALLOWED_DIRECTIVES } from "./constants/directives";
import { NONE } from "./constants/values";
import {
	CSPHeaderParams,
	CSPDirectives,
	CSPDirectiveName,
	CSPPreset,
	CSPPresetsArray,
	CSPListDirectiveValue,
} from "./types";

export * from "./types";
export * from "./constants/directives";
export * from "./constants/values";

/**
 * Build CSP header value from params
 */
export function getCSP(params: CSPHeaderParams = {}): string {
	const { directives = {}, presets = {}, reportUri, processValue } = params;
	const mergedPolicies = applyPresets(directives, normalizePresetsList(presets));
	const parts: string[] = [];

	for (const [name, value] of mergedPolicies) {
		if (value) {
			parts.push(getDirectiveString(name, value, processValue));
		}
	}
	if (reportUri) {
		parts.push(getDirectiveString("report-uri", reportUri, processValue));
	}
	return parts.join(" ");
}

/**
 * Build CSP nonce string
 */
export function nonce(nonceKey: string): string {
	return `'nonce-${nonceKey}'`;
}

// Keep each input list until serialization so preset merges retain their existing semantics.
type DirectiveInputs = string | boolean | CSPListDirectiveValue[];

function getDirectiveString(
	name: CSPDirectiveName,
	inputs: DirectiveInputs,
	processValue: CSPHeaderParams["processValue"]
): string {
	if (typeof inputs === "boolean") {
		return `${name};`;
	}
	const merged = Array.isArray(inputs) && inputs.length > 1;
	const rules = typeof inputs === "string" ? [inputs] : inputs.flat();
	const omitNone = merged && rules.some(rule => rule !== NONE);
	const values = rules.filter((rule): rule is string => !!rule && !(omitNone && rule === NONE));
	const sourceList = isSourceList(name);
	if (sourceList && processValue) {
		const resolved = values.map(value => processValue(value, name));
		if (resolved.some((value, i) => value !== values[i])) {
			const sources = resolved.flatMap(value => value.match(/[^\t\n\f\r ]+/g) ?? []);
			const unique = new Set(sources);
			const result = unique.size === sources.length ? resolved : [...unique];
			return `${name} ${result.join(" ")};`;
		}
	}

	// Presets deduplicate literal rules. Reporting and other non-source values may then coincide.
	const distinct = merged ? [...new Set(values)] : values;
	const result = processValue && !sourceList ? distinct.map(value => processValue(value, name)) : distinct;
	return `${name} ${result.join(" ")};`;
}

function isSourceList(name: CSPDirectiveName): boolean {
	return name.includes("-src") || name === "base-uri" || name === "form-action" ||
		name === "frame-ancestors" || name === "navigate-to";
}

/**
 * Normalize different presets list formats to array format
 */
function normalizePresetsList(presets: CSPPreset): CSPPresetsArray {
	return Array.isArray(presets) ? presets : Object.values(presets);
}

/**
 * Merges presets to policy
 */
function applyPresets(
	directives: Partial<CSPDirectives>,
	presets: CSPPresetsArray
) {
	const mergedPolicies = new Map<CSPDirectiveName, DirectiveInputs>();

	for (const preset of [directives, ...presets]) {
		for (const directiveName in preset) {
			if (!Object.hasOwn(ALLOWED_DIRECTIVES, directiveName)) {
				continue;
			}
			const name = directiveName as CSPDirectiveName;
			const value = preset[name];
			if (value === undefined) {
				continue;
			}

			if (Array.isArray(value)) {
				const lists = mergedPolicies.get(name);
				if (Array.isArray(lists)) {
					lists.push(value);
				} else {
					mergedPolicies.set(name, [value]);
				}
			} else {
				mergedPolicies.set(name, value);
			}
		}
	}

	return mergedPolicies;
}
