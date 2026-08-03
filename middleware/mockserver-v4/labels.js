"use strict";

// Per-language overrides for the OData V4 Common.Label / UI.HeaderInfo annotations in
// metadata.xml. English is the language already baked into metadata.xml itself, so it
// does not need an entry here - only languages that should differ are listed.
module.exports = {
	ru: {
		properties: {
			ProductID: "Артикул",
			Name: "Наименование",
			Category: "Категория",
			Supplier: "Поставщик",
			Price: "Цена",
			CurrencyCode: "Валюта",
			StockQuantity: "Кол-во на складе",
			Availability: "В наличии",
			ReleaseDate: "Дата выпуска"
		},
		headerInfo: {
			typeName: "Товар",
			typeNamePlural: "Товары"
		}
	}
};
