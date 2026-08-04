"use strict";

// Per-language overrides for the OData V4 Common.Label / UI.HeaderInfo annotations in
// metadata.xml. English is the language already baked into metadata.xml itself, so it
// does not need an entry here - only languages that should differ are listed.
module.exports = {
	ru: {
		properties: {},
		headerInfo: {
			typeName: "Товар",
			typeNamePlural: "Товары"
		}
	}
};
