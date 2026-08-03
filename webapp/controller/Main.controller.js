sap.ui.define([
	"sap/ui/core/mvc/Controller"
], function (Controller) {
	"use strict";

	return Controller.extend("poc.annotationtable.controller.Main", {
		onSearch: function () {
			const oTable = this.byId("productsTable");
			if (oTable) {
				oTable.rebind();
			}
		}
	});
});
