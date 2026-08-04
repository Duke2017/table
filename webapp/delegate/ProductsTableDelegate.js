sap.ui.define([
	"sap/ui/mdc/odata/v4/TableDelegate",
	"sap/ui/mdc/table/Column",
	"sap/m/Text",
	"sap/m/Switch"
], function (V4TableDelegate, MDCColumn, Text, Switch) {
	"use strict";

	// Custom delegate: Product exposes only generic, anonymized slots (Attr1..9, Param1..9).
	// Which slots are active, their business names, and - for parameters - their control
	// type come from the FieldConfigs entity set instead of $metadata annotations, since
	// that's regular data and can change at runtime without redeploying $metadata.
	const Delegate = Object.assign({}, V4TableDelegate);

	const mFieldConfigs = new window.WeakMap();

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

	// Attributes always render as plain text. Parameters render according to their
	// configured control type - only "Switch" gets a distinct template for now; "Input"
	// and "Select" fall back to text (their value-list/formatting isn't wired up yet).
	function createTemplate(sPropertyName, oConfig) {
		if (oConfig && oConfig.Kind === "Parameter" && oConfig.Type === "Switch") {
			return new Switch({
				enabled: true,
				
				state: "{" + sPropertyName + "}"
			});
		}
		return new Text({ text: "{" + sPropertyName + "}" });
	}

	// Used by the table's column personalization (Add Column) dialog
	Delegate.addItem = function (oTable, sPropertyName) {
		const oConfigByName = mFieldConfigs.get(oTable) || {};
		const oConfig = oConfigByName[sPropertyName];
		const sLabel = (oConfig && oConfig.Label) || sPropertyName;
		return Promise.resolve(createColumn(sPropertyName, sLabel, oConfig));
	};

	return Delegate;
});
