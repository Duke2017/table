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

	// "Effort" is a real, server-computed Product property, persisted and recomputed
	// server-side whenever Price (Attr4) is PATCHed (see mockserver-v4/index.js). $metadata
	// declares that dependency via a Common.SideEffects annotation on Attr4, but plain
	// sap.ui.mdc (unlike full Fiori Elements) doesn't read that annotation and request side
	// effects automatically - so the Price input's change handler below asks for Effort
	// explicitly via Context#requestSideEffects. Effort also isn't one of the generic
	// Attr/Param slots, so it has no row in FieldConfigs and has to be added to the property
	// list by hand.
	const EFFORT_PROPERTY_NAME = "Effort";
	const PRICE_PROPERTY_NAME = "Attr4";

	Delegate.updateBindingInfo = function (oTable, oBindingInfo) {
		V4TableDelegate.updateBindingInfo.apply(this, arguments);
		oBindingInfo.path = oTable.getPayload().collectionPath;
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

			// Not sortable/filterable - it's a derived value, not something users reason
			// about as a filter/sort criterion - and never removable (see Delegate.removeItem
			// below), so it's always present in the table regardless of personalization.
			aPropertyInfos.push({
				name: EFFORT_PROPERTY_NAME,
				path: EFFORT_PROPERTY_NAME,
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

	// Attributes (and Effort, which has no FieldConfig row) always render as plain text.
	// Parameters render according to their configured control type - "Switch" and "Input"
	// have distinct templates; "Select" falls back to text (its value-list isn't wired up yet).
	function createTemplate(sPropertyName, oConfig) {
		if (oConfig && oConfig.Kind === "Parameter" && oConfig.Type === "Switch") {
			return new Switch({
				enabled: true,
				state: "{" + sPropertyName + "}"
			});
		}
		if (oConfig && oConfig.Kind === "Parameter" && oConfig.Type === "Input") {
			const oInput = new Input({
				value: "{" + sPropertyName + "}"
			});
			if (sPropertyName === PRICE_PROPERTY_NAME) {
				oInput.attachChange(onPriceChange);
			}
			return oInput;
		}
		return new Text({ text: "{" + sPropertyName + "}" });
	}

	// Price was just PATCHed (or is about to be, for $auto groups) - ask the model to
	// re-fetch Effort once that PATCH has gone through, per the Common.SideEffects
	// annotation on Attr4 in $metadata.
	function onPriceChange(oEvent) {
		const oContext = oEvent.getSource().getBindingContext();
		if (oContext) {
			oContext.requestSideEffects([{ $PropertyPath: EFFORT_PROPERTY_NAME }]);
		}
	}

	// Used by the table's column personalization (Add Column) dialog
	Delegate.addItem = function (oTable, sPropertyName) {
		const oConfigByName = mFieldConfigs.get(oTable) || {};
		const oConfig = oConfigByName[sPropertyName];
		const sLabel = (oConfig && oConfig.Label) || sPropertyName;
		return Promise.resolve(createColumn(sPropertyName, sLabel, oConfig));
	};

	// Effort must always be visible. AggregationBaseDelegate#removeItem's return value only
	// controls whether the removed column instance gets destroyed afterwards - by the time
	// it's called, the flexibility change handler has *already* taken the column out of the
	// table's columns aggregation (see sap.ui.mdc's ItemBaseFlex#_apply) - so resolving
	// false alone does not keep it visible. Instead, keep the (now-detached but not
	// destroyed) column alive and add it straight back.
	Delegate.removeItem = function (oTable, oItem) {
		if (oItem.getPropertyKey && oItem.getPropertyKey() === EFFORT_PROPERTY_NAME) {
			oTable.addColumn(oItem);
			return Promise.resolve(false);
		}
		return V4TableDelegate.removeItem.apply(this, arguments);
	};

	return Delegate;
});
