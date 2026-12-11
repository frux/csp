import {
	CSPDirectiveName,
	CSPHeaderParams,
	getCSP,
	nonce,
	NONE,
	SELF,
} from "../src";

describe("CSP building", () => {
	test("should correctly make policy with the only rule", () => {
		expect(
			getCSP({
				directives: {
					"script-src": ["host.com"],
				},
			})
		).toBe("script-src host.com;");
	});

	test("should correctly make policy with many rules", () => {
		expect(
			getCSP({
				directives: {
					"script-src": [
						"host1.com",
						"host2.com",
						"host3.com",
						"host4.com",
					],
				},
			})
		).toBe("script-src host1.com host2.com host3.com host4.com;");
	});

	test("should correctly make policy with constants", () => {
		expect(
			getCSP({
				directives: {
					"script-src": [SELF, "host.com"],
				},
			})
		).toBe("script-src 'self' host.com;");
	});

	test("should correctly make policy with many directives", () => {
		expect(
			getCSP({
				directives: {
					"script-src": ["host1.com", "host2.com"],
					"style-src": ["host1.com", "host2.com"],
				},
			})
		).toBe(
			"script-src host1.com host2.com; style-src host1.com host2.com;"
		);
	});
});

describe("processValue", () => {
	test("resolves values from directives and presets before deduplicating each source list", () => {
		const params: CSPHeaderParams = {
			directives: {
				"img-src": ["cdn.%env%", SELF, false],
				"connect-src": ["cdn.%env%", "cdn.dev"],
			},
			presets: { cdn: { "img-src": ["cdn.dev", "images.dev"] } },
			processValue: (value, name) => value.replace("%env%", name === "img-src" ? "dev" : "test"),
		};
		expect(getCSP(params)).toBe("img-src cdn.dev 'self' images.dev; connect-src cdn.test cdn.dev;");
	});

	test("processes scalar strings and reportUri as whole values, skipping flags and overridden values", () => {
		const processValue = jest.fn((value: string, name: CSPDirectiveName) => value.replace("%name%", name));
		const csp = getCSP({
			directives: { "report-to": "old", "upgrade-insecure-requests": true, "img-src": [false] },
			presets: [{ "report-to": "%name%" }],
			reportUri: "/%name%  /report-uri",
			processValue,
		});
		expect(csp).toBe("report-to report-to; upgrade-insecure-requests; img-src ; report-uri /report-uri  /report-uri;");
		expect(processValue.mock.calls).toEqual([["%name%", "report-to"], ["/%name%  /report-uri", "report-uri"]]);
	});

	test("preserves literal lists without a substitution and keeps preset merge behavior", () => {
		const directives = { "img-src": ["a", "a"], "trusted-types": ["p", "p"] };
		const expected = "img-src a a; trusted-types p p;";
		expect(getCSP({ directives })).toBe(expected);
		expect(getCSP({ directives, processValue: value => value })).toBe(expected);
		expect(getCSP({ directives, presets: [directives] })).toBe("img-src a; trusted-types p;");
	});

	test("keeps the first resolved source even when an entry contains several expressions", () => {
		expect(getCSP({
			directives: { "img-src": ["a.%env%  b.dev", "a.dev"], "report-uri": "/a  /a" },
			processValue: value => value.replace("%env%", "dev"),
		})).toBe("img-src a.dev b.dev; report-uri /a  /a;");
	});
});

describe("Empty input", () => {
	test("should return empty string with no args", () => {
		expect(getCSP()).toBe("");
	});
	test("should return empty string with empty both policies and presets", () => {
		expect(getCSP({})).toBe("");
	});
});

describe("Validation", () => {
	test("should filter unknown directives", () => {
		expect(
			getCSP({
				directives: {
					"script-src": ["test1"],
					["foo1" as unknown as CSPDirectiveName]: ["bar1"],
				},
				presets: [
					{
						"style-src": ["test2"],
						["foo2" as unknown as CSPDirectiveName]: ["bar2"],
					},
				],
			})
		).toBe("script-src test1; style-src test2;");
	});

	test("should filter empty directives", () => {
		expect(
			getCSP({
				directives: {
					"script-src": ["test1", false],
				},
				presets: [
					{
						"style-src": ["test2", false],
					},
				],
			})
		).toBe("script-src test1; style-src test2;");
	});
});

describe("Report URI", () => {
	test("shold add report-uri to CSP string", () => {
		expect(
			getCSP({
				directives: { "script-src": ["test.com"] },
				reportUri: "csp-report.test.com",
			})
		).toBe("script-src test.com; report-uri csp-report.test.com;");
	});
});

describe("report-to", () => {
	test("should add report-to to CSP string", () => {
		expect(
			getCSP({
				directives: {
					"script-src": ["test.com"],
					"report-to": "my-report-group",
				},
			})
		).toBe("script-src test.com; report-to my-report-group;");
	});
});

describe("Presets", () => {
	describe("Array format", () => {
		test("should add new directives", () => {
			expect(
				getCSP({
					directives: {
						"script-src": ["domain1.com"],
					},
					presets: [
						{
							"style-src": ["domain1.com"],
						},
					],
				})
			).toBe("script-src domain1.com; style-src domain1.com;");
		});

		test("should rewrite merge with existing rules", () => {
			expect(
				getCSP({
					directives: {
						"script-src": ["domain1.com"],
					},
					presets: [
						{
							"script-src": ["domain2.com"],
						},
					],
				})
			).toBe("script-src domain1.com domain2.com;");
		});

		test("should remove 'none' directive when merging with well-defined directive", () => {
			expect(
				getCSP({
					directives: {
						"script-src": ["domain1.com"],
					},
					presets: [
						{
							"script-src": [NONE],
						},
					],
				})
			).toBe("script-src domain1.com;");
		});

		test("should remove 'none' directive when merging with well-defined preset", () => {
			expect(
				getCSP({
					directives: {
						"script-src": [NONE],
					},
					presets: [
						{
							"script-src": ["domain2.com"],
						},
					],
				})
			).toBe("script-src domain2.com;");
		});

		test("should work with empty policies", () => {
			expect(
				getCSP({
					directives: {},
					presets: [
						{
							"script-src": ["domain1.com"],
						},
					],
				})
			).toBe("script-src domain1.com;");
		});

		test("should work with no policies", () => {
			expect(
				getCSP({
					presets: [
						{
							"script-src": ["domain1.com"],
						},
					],
				})
			).toBe("script-src domain1.com;");
		});

		test("should work with empty presets list", () => {
			expect(
				getCSP({
					directives: {
						"script-src": ["domain1.com"],
					},
					presets: [],
				})
			).toBe("script-src domain1.com;");
		});

		test("should remove duplicating rules", () => {
			expect(
				getCSP({
					directives: {
						"script-src": ["domain1.com", "domain2.com"],
						"style-src": ["domain1.com"],
					},
					presets: [
						{
							"script-src": ["domain2.com"],
							"style-src": ["domain2.com"],
						},
					],
				})
			).toBe(
				"script-src domain1.com domain2.com; style-src domain1.com domain2.com;"
			);
		});

		test("should not mutate source policies", () => {
			const params: CSPHeaderParams = {
				directives: {
					"script-src": ["domain1.com"],
				},
				presets: [
					{
						"script-src": ["domain2.com"],
					},
				],
			};

			getCSP(params);

			expect(params).toMatchObject({
				directives: {
					"script-src": ["domain1.com"],
				},
				presets: [
					{
						"script-src": ["domain2.com"],
					},
				],
			});
		});
	});

	describe("Object format", () => {
		test("should add new directives", () => {
			expect(
				getCSP({
					directives: {
						"script-src": ["domain1.com"],
					},
					presets: {
						myPreset: {
							"style-src": ["domain1.com"],
						},
					},
				})
			).toBe("script-src domain1.com; style-src domain1.com;");
		});

		test("should rewrite merge with existing rules", () => {
			expect(
				getCSP({
					directives: {
						"script-src": ["domain1.com"],
					},
					presets: {
						myPreset: {
							"script-src": ["domain2.com"],
						},
					},
				})
			).toBe("script-src domain1.com domain2.com;");
		});

		test("should remove 'none' directive when merging with well-defined directive", () => {
			expect(
				getCSP({
					directives: {
						"script-src": ["domain1.com"],
					},
					presets: {
						myPreset: {
							"script-src": [NONE],
						},
					},
				})
			).toBe("script-src domain1.com;");
		});

		test("should remove 'none' directive when merging with well-defined preset", () => {
			expect(
				getCSP({
					directives: {
						"script-src": [NONE],
					},
					presets: {
						myPreset: {
							"script-src": ["domain2.com"],
						},
					},
				})
			).toBe("script-src domain2.com;");
		});

		test("should work with empty policies", () => {
			expect(
				getCSP({
					directives: {},
					presets: {
						myPreset: {
							"script-src": ["domain1.com"],
						},
					},
				})
			).toBe("script-src domain1.com;");
		});

		test("should work with no policies", () => {
			expect(
				getCSP({
					presets: {
						myPreset: {
							"script-src": ["domain1.com"],
						},
					},
				})
			).toBe("script-src domain1.com;");
		});

		test("should work with empty presets list", () => {
			expect(
				getCSP({
					directives: {
						"script-src": ["domain1.com"],
					},
					presets: {},
				})
			).toBe("script-src domain1.com;");
		});

		test("should remove duplicating rules", () => {
			expect(
				getCSP({
					directives: {
						"script-src": ["domain1.com", "domain2.com"],
						"style-src": ["domain1.com"],
					},
					presets: {
						myPreset: {
							"script-src": ["domain2.com"],
							"style-src": ["domain2.com"],
						},
					},
				})
			).toBe(
				"script-src domain1.com domain2.com; style-src domain1.com domain2.com;"
			);
		});

		test("should not mutate source policies", () => {
			const params: CSPHeaderParams = {
				directives: {
					"script-src": ["domain1.com"],
				},
				presets: {
					myPreset: {
						"script-src": ["domain2.com"],
					},
				},
			};

			getCSP(params);

			expect(params).toMatchObject({
				directives: {
					"script-src": ["domain1.com"],
				},
				presets: {
					myPreset: {
						"script-src": ["domain2.com"],
					},
				},
			});
		});
	});
});

describe("Boolean directives", () => {
	test("should enable rule with true", () => {
		expect(
			getCSP({
				directives: {
					"script-src": ["domain1.com"],
					"block-all-mixed-content": true,
				},
			})
		).toBe("script-src domain1.com; block-all-mixed-content;");
	});

	test("should disable rule with false", () => {
		expect(
			getCSP({
				directives: {
					"script-src": ["domain1.com"],
					"block-all-mixed-content": false,
				},
			})
		).toBe("script-src domain1.com;");
	});
});

describe("Nonce", () => {
	test("should build nonce string for CSP-header", () => {
		expect(nonce("nonceKey")).toBe("'nonce-nonceKey'");
	});
});
