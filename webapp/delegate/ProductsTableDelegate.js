sap.ui.define([
	"sap/ui/mdc/odata/v4/TableDelegate",
	"sap/ui/mdc/table/Column",
	"sap/m/Text",
	"sap/m/Switch",
	"sap/m/Input"
], function (V4TableDelegate, MDCColumn, Text, Switch, Input) {
	"use strict";

	// Custom delegate: Product exposes only generic, anonymized slots (Attr1..9, Param1..9).
	// Which slots are active, their business names, and - for parameters - their control
	// type come from the FieldConfigs entity set instead of $metadata annotations, since
	// that's regular data and can change at runtime without redeploying $metadata.
	const Delegate = Object.assign({}, V4TableDelegate);

	const mFieldConfigs = new window.WeakMap();

	// "Effort" is a UI-only calculated column: it has no slot in the Product entity and no
	// row in FieldConfigs, so it's hardcoded here instead of being data-driven like the rest
	// of the table. It shows the Price parameter (Attr4) times two, recalculated live via
	// expression binding whenever Price is edited - no change handler required.
	const EFFORT_PROPERTY_NAME = "Effort";
	const PRICE_PROPERTY_NAME = "Attr4";

	Delegate.updateBindingInfo = function (oTable, oBindingInfo) {
		V4TableDelegate.updateBindingInfo.apply(this, arguments);
		oBindingInfo.path = oTable.getPayload().collectionPath;

		// Effort isn't a real Product property - make sure it can never end up in $select
		// even if the base delegate's property helper tries to select every known column.
		if (oBindingInfo.parameters && Array.isArray(oBindingInfo.parameters.$select)) {
			oBindingInfo.parameters.$select = oBindingInfo.parameters.$select.filter(function (sName) {
				return sName !== EFFORT_PROPERTY_NAME;
			});
		}
	};

	Delegate.fetchProperties = function (oTable) {
		const oModel = oTable.getModel();

		return fetchFieldConfigs(oModel).then(function (aFieldConfigs) {
			const aVisible = aFieldConfigs.filter(function (oConfig) {
				return oConfig.Visible;
			});

			const oConfigByName = {};
			aVisible.forEach(function (oConfig) {
				oConfigByName[oConfig.Key] = oConfig;
			});
			mFieldConfigs.set(oTable, oConfigByName);

			const aPropertyInfos = aVisible.map(function (oConfig) {
				return {
					name: oConfig.Key,
					path: oConfig.Key,
					label: oConfig.Label || oConfig.Key,
					dataType: "Edm.String",
					sortable: true,
					filterable: true
				};
			});

			// Effort has no backing property on the Product entity, so it's appended without
			// a "path" - it must never be picked up in $select, and it isn't sortable/filterable.
			aPropertyInfos.push({
				name: EFFORT_PROPERTY_NAME,
				label: "Effort",
				dataType: "Edm.String",
				sortable: false,
				filterable: false
			});

			createInitialColumns(oTable, aPropertyInfos);

			return aPropertyInfos;
		});
	};

	function fetchFieldConfigs(oModel) {
		const oListBinding = oModel.bindList("/FieldConfigs");
		return oListBinding.requestContexts(0, 100).then(function (aContexts) {
			return aContexts.map(function (oContext) {
				return oContext.getObject();
			});
		});
	}

	function createInitialColumns(oTable, aPropertyInfos) {
		if (oTable.getColumns().length > 0) {
			return;
		}
		const oConfigByName = mFieldConfigs.get(oTable) || {};
		aPropertyInfos.forEach(function (oPropertyInfo) {
			if (oPropertyInfo.name === EFFORT_PROPERTY_NAME) {
				oTable.addColumn(createEffortColumn());
				return;
			}
			oTable.addColumn(createColumn(oPropertyInfo.name, oPropertyInfo.label, oConfigByName[oPropertyInfo.name]));
		});
	}

	function createColumn(sPropertyName, sLabel, oConfig) {
		return new MDCColumn({
			propertyKey: sPropertyName,
			header: sLabel,
			template: createTemplate(sPropertyName, oConfig)
		});
	}

	function createEffortColumn() {
		return new MDCColumn({
			propertyKey: EFFORT_PROPERTY_NAME,
			header: "Effort",
			template: new Text({
				text: "{= (parseFloat(${" + PRICE_PROPERTY_NAME + "}) || 0) * 2 }"
			})
		});
	}

	// Attributes always render as plain text. Parameters render according to their
	// configured control type - "Switch" and "Input" have distinct templates; "Select"
	// falls back to text (its value-list isn't wired up yet).
	function createTemplate(sPropertyName, oConfig) {
		if (oConfig && oConfig.Kind === "Parameter" && oConfig.Type === "Switch") {
			return new Switch({
				enabled: true,
				state: "{" + sPropertyName + "}"
			});
		}
		if (oConfig && oConfig.Kind === "Parameter" && oConfig.Type === "Input") {
			return new Input({
				value: "{" + sPropertyName + "}"
			});
		}
		return new Text({ text: "{" + sPropertyName + "}" });
	}

	// Used by the table's column personalization (Add Column) dialog
	Delegate.addItem = function (oTable, sPropertyName) {
		if (sPropertyName === EFFORT_PROPERTY_NAME) {
			return Promise.resolve(createEffortColumn());
		}
		const oConfigByName = mFieldConfigs.get(oTable) || {};
		const oConfig = oConfigByName[sPropertyName];
		const sLabel = (oConfig && oConfig.Label) || sPropertyName;
		return Promise.resolve(createColumn(sPropertyName, sLabel, oConfig));
	};

	return Delegate;
});
