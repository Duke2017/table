sap.ui.define([
	"sap/ui/mdc/FilterBarDelegate",
	"sap/ui/mdc/FilterField",
	"sap/ui/mdc/odata/v4/TypeMap"
], function (BaseFilterBarDelegate, FilterField, ODataV4TypeMap) {
	"use strict";

	// Custom delegate: reads UI.SelectionFields (filter fields) from the OData V4 metadata
	// annotations instead of relying on Fiori Elements' internal (private) annotation delegates.
	const Delegate = Object.assign({}, BaseFilterBarDelegate);

	const mPropertyInfos = new window.WeakMap();

	Delegate.getTypeMap = function () {
		return ODataV4TypeMap;
	};

	Delegate.fetchProperties = function (oFilterBar) {
		const oModel = oFilterBar.getModel();
		const oMetaModel = oModel.getMetaModel();
		const sEntityPath = oFilterBar.getPayload().collectionPath;

		// Note the slash before "@": SelectionFields is annotated on the *entity type*, and
		// a slash after a collection path resolves annotations against its row type rather
		// than the entity set itself (see ODataMetaModel's path-syntax documentation).
		return Promise.all([
			oMetaModel.requestObject(sEntityPath + "/@com.sap.vocabularies.UI.v1.SelectionFields"),
			fetchFieldLabels(oModel)
		]).then(function (aResults) {
			const aSelectionFields = aResults[0];
			const oLabelsByKey = aResults[1];

			const aFieldPaths = (aSelectionFields || []).map(function (vItem) {
				// PropertyPath collection entries may be plain strings or {$PropertyPath: "..."}
				return typeof vItem === "string" ? vItem : vItem.$PropertyPath;
			}).filter(Boolean);

			return Promise.all(aFieldPaths.map(function (sPath) {
				return oMetaModel.requestObject(sEntityPath + "/" + sPath).then(function (oPropertyMeta) {
					const sEdmType = oPropertyMeta.$Type;
					return {
						name: sPath,
						path: sPath,
						// Business name comes from the FieldConfigs entity set - the same
						// source the table uses - instead of a static Common.Label
						// annotation, so both stay in sync when the config changes.
						label: oLabelsByKey[sPath] || sPath,
						// FilterField#dataType expects an actual type class name (e.g.
						// "sap.ui.model.odata.type.String"), not the raw EDM alias.
						dataType: ODataV4TypeMap.getDataTypeClassName(sEdmType),
						maxConditions: sEdmType === "Edm.Boolean" ? 1 : -1
					};
				});
			}));
		}).then(function (aPropertyInfos) {
			const oMeta = {};
			aPropertyInfos.forEach(function (oInfo) {
				oMeta[oInfo.name] = oInfo;
			});
			mPropertyInfos.set(oFilterBar, oMeta);

			createInitialFilterFields(oFilterBar, aPropertyInfos);

			return aPropertyInfos;
		});
	};

	function fetchFieldLabels(oModel) {
		const oListBinding = oModel.bindList("/FieldConfigs");
		return oListBinding.requestContexts(0, 100).then(function (aContexts) {
			const oLabelsByKey = {};
			aContexts.forEach(function (oContext) {
				const oConfig = oContext.getObject();
				oLabelsByKey[oConfig.Key] = oConfig.Label;
			});
			return oLabelsByKey;
		});
	}

	function createInitialFilterFields(oFilterBar, aPropertyInfos) {
		if (oFilterBar.getFilterItems().length > 0) {
			return;
		}
		aPropertyInfos.forEach(function (oPropertyInfo) {
			oFilterBar.addFilterItem(createFilterField(oPropertyInfo));
		});
	}

	function createFilterField(oPropertyInfo) {
		return new FilterField({
			propertyKey: oPropertyInfo.name,
			label: oPropertyInfo.label,
			dataType: oPropertyInfo.dataType,
			maxConditions: oPropertyInfo.maxConditions,
			conditions: "{$filters>/conditions/" + oPropertyInfo.name + "}"
		});
	}

	// Used by the filter bar's Adapt Filters dialog
	Delegate.addItem = function (oFilterBar, sPropertyName) {
		const oMeta = mPropertyInfos.get(oFilterBar) || {};
		const oPropertyInfo = oMeta[sPropertyName] || { name: sPropertyName, label: sPropertyName, dataType: ODataV4TypeMap.getDataTypeClassName("Edm.String"), maxConditions: -1 };
		return Promise.resolve(createFilterField(oPropertyInfo));
	};

	return Delegate;
});
