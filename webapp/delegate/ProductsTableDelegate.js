sap.ui.define([
	"sap/ui/mdc/odata/v4/TableDelegate",
	"sap/ui/mdc/table/Column",
	"sap/m/Text"
], function (V4TableDelegate, MDCColumn, Text) {
	"use strict";

	// Custom delegate: reads UI.LineItem (columns) from the OData V4 metadata annotations
	// instead of relying on Fiori Elements' internal (private) annotation delegates.
	const Delegate = Object.assign({}, V4TableDelegate);

	const mColumnLabels = new window.WeakMap();

	Delegate.updateBindingInfo = function (oTable, oBindingInfo) {
		V4TableDelegate.updateBindingInfo.apply(this, arguments);
		oBindingInfo.path = oTable.getPayload().collectionPath;
	};

	Delegate.fetchProperties = function (oTable) {
		const oMetaModel = oTable.getModel().getMetaModel();
		const sEntityPath = oTable.getPayload().collectionPath;

		// Note the slash before "@": LineItem is annotated on the *entity type*, and a
		// slash after a collection path resolves annotations against its row type rather
		// than the entity set itself (see ODataMetaModel's path-syntax documentation).
		return oMetaModel.requestObject(sEntityPath + "/@com.sap.vocabularies.UI.v1.LineItem").then(function (aLineItems) {
			const aFieldPaths = (aLineItems || [])
				.map(function (oDataField) {
					return oDataField.Value && oDataField.Value.$Path;
				})
				.filter(Boolean);

			return Promise.all(aFieldPaths.map(function (sPath) {
				return Promise.all([
					oMetaModel.requestObject(sEntityPath + "/" + sPath),
					oMetaModel.requestObject(sEntityPath + "/" + sPath + "@com.sap.vocabularies.Common.v1.Label")
				]).then(function (aResults) {
					return {
						name: sPath,
						path: sPath,
						label: aResults[1] || sPath,
						dataType: aResults[0].$Type,
						sortable: true,
						filterable: true
					};
				});
			}));
		}).then(function (aPropertyInfos) {
			const oLabels = {};
			aPropertyInfos.forEach(function (oInfo) {
				oLabels[oInfo.name] = oInfo.label;
			});
			mColumnLabels.set(oTable, oLabels);

			createInitialColumns(oTable, aPropertyInfos);

			return aPropertyInfos;
		});
	};

	function createInitialColumns(oTable, aPropertyInfos) {
		if (oTable.getColumns().length > 0) {
			return;
		}
		aPropertyInfos.forEach(function (oPropertyInfo) {
			oTable.addColumn(createColumn(oPropertyInfo.name, oPropertyInfo.label));
		});
	}

	function createColumn(sPropertyName, sLabel) {
		return new MDCColumn({
			propertyKey: sPropertyName,
			header: sLabel,
			template: new Text({ text: "{" + sPropertyName + "}" })
		});
	}

	// Used by the table's column personalization (Add Column) dialog
	Delegate.addItem = function (oTable, sPropertyName) {
		const oLabels = mColumnLabels.get(oTable) || {};
		return Promise.resolve(createColumn(sPropertyName, oLabels[sPropertyName] || sPropertyName));
	};

	return Delegate;
});
