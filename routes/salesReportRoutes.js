const express = require("express");
const router = express.Router();
const pdf = require("html-pdf");
const axios = require("axios"); 
const { poolPromise } = require('../db');


// ✅ Get company details from database
const getCompanyDetails = async () => {
  try {
   const pool = await poolPromise;  
    const result = await pool.request().query(`
      SELECT TOP 1 
        Name,
        Address1_Line1,
        Address1_Line2,
        Address1_Line3,
        Address1_City,
        Address1_State,
        Address1_PostalCode,
        Address1_Telephone1,
        Address1_Telephone2
      FROM UCS.dbo.Organization
    `);

    if (result.recordset[0]) {
      return result.recordset[0];
    }
    return {};
  } catch (err) {
    console.error("Error fetching company:", err);
    return {};
  }
};

const getLogoBase64 = async () => {
  try {
    const logoUrl = "https://uniprosg.com/wp-content/uploads/2024/09/unipro-logo-green-1.png";
    const response = await axios.get(logoUrl, {
      responseType: 'arraybuffer',
      timeout: 10000
    });
    const base64 = Buffer.from(response.data, 'binary').toString('base64');
    const mimeType = response.headers['content-type'] || 'image/png';
    console.log("✅ Logo loaded successfully");
    return `data:${mimeType};base64,${base64}`;
  } catch (err) {
    console.error("❌ Logo fetch error:", err.message);
    return null;
  }
};

// ✅ Common function to generate totals for any report - SINGLE LINE FORMAT
function generateTotalsHTML(displayColumns, pageData, mappedData, totalPages, page) {
  // Text columns - ivanga total kaamikakoodathu
  const textColumns = ['Month', 'Item', 'DishGroupName', 'CategoryName', 'GstType', 'Hour', 'Group', 'TransactionMode', 'Date', 'TerminalCode', 'DishName', 'OrderDateTime', 'TotalDetailLineAmount', 'Year', 'No of Bills', 'Qty'];
  
  // Numeric columns mattum eduthukko (first column skip pannu)
  const numericColumns = displayColumns.slice(1).filter(col => !textColumns.includes(col));
  
  // Page Total - Single line la ellam oru row ah (first image style)
  let pageTotalHtml = '';
  if (numericColumns.length > 0) {
    const pageTotalValues = numericColumns.map(col => {
      const pageTotal = pageData.reduce((sum, row) => sum + (Number(row[col]) || 0), 0);
      return `${pageTotal.toFixed(2)}`;
    }).join("   ");
    
    pageTotalHtml = `
      <div class="page-total-section" style="margin-top: 15px; padding: 8px 12px; background: #f8f9fa; border-radius: 4px; border: 1px solid #e0e0e0;">
        <div style="text-align: right;">
          <strong>Total:</strong> ${pageTotalValues}
        </div>
      </div>
    `;
  }
  
  // Grand Total (only on last page) - Same single line format
  let grandTotalHtml = '';
  if (numericColumns.length > 0 && page === totalPages - 1) {
    const grandTotalValues = numericColumns.map(col => {
      const grandTotal = mappedData.reduce((sum, row) => sum + (Number(row[col]) || 0), 0);
      return `${grandTotal.toFixed(2)}`;
    }).join("   ");
    
    grandTotalHtml = `
      <div class="grand-total-section" style="margin-top: 20px; padding: 10px 15px; background: #eef2f8; border-top: 2px solid #1a3c5a; border-bottom: 1px solid #1a3c5a;">
        <div style="text-align: right;">
          <strong>GRAND TOTAL:</strong> ${grandTotalValues}
        </div>
      </div>
    `;
  }
  
  return { pageTotalHtml, grandTotalHtml };
}

const getReportQuery = (params) => {
  const { orderSales, dayEnd, bySales, byItem, fromDate, toDate, category, dishGroup } = params;

  const finalFrom = fromDate;
  const finalTo = toDate;

  const dateFilter = (field) => {
    if (finalFrom && finalTo) {
      return `AND ${field} >= '${finalFrom}' AND ${field} <= '${finalTo} 23:59:59'`;
    }
    return "";
  };

  // ✅ 1. Sales Summary
  if (bySales === "Summary") {
    return {
      query: `
        SELECT 
          CONVERT(VARCHAR, InvoiceDate, 103) AS Date,
          ROUND(SUM(ItemSales), 2) AS Sales,
          ROUND(SUM(FOC), 2) AS FOC,
          ROUND(SUM(Discount), 2) AS Disc,
          ROUND(SUM(SVC), 2) AS SVC,
          ROUND(SUM(Tax), 2) AS [Tax 7%],
          ROUND(SUM(Tips), 2) AS Tips,
          ROUND(SUM(Rnd), 2) AS Rnd,
          ROUND(SUM(ENT), 2) AS ENT,
          ROUND(SUM(Cash), 2) AS Cash,
          ROUND(SUM(Master), 2) AS Master,
          ROUND(SUM(Visa), 2) AS Visa
        FROM vw_Paymodesales
        WHERE InvoiceDate >= '${finalFrom}' 
          AND InvoiceDate <= '${finalTo} 23:59:59'
        GROUP BY CONVERT(VARCHAR, InvoiceDate, 103)
        ORDER BY MIN(InvoiceDate)
      `
    };
  }

if (bySales === "BusinessType") {
  return {
    query: `
      SELECT 
        CONVERT(VARCHAR, ri.InvoiceDate, 103) AS Date,

        CASE 
          WHEN ro.IsTakeAway = 1 THEN 'Take Away'
          ELSE 'Dine In'
        END AS Type,

        CAST(SUM(ro.TotalLineItemAmount) AS DECIMAL(10,2)) AS [Sub Total],

        CAST(SUM(ISNULL(ri.TotalDiscountAmount,0)) AS DECIMAL(10,2)) AS Discount,

        CAST(SUM(ISNULL(ro.ServiceCharge,0)) AS DECIMAL(10,2)) AS ServiceCharge,

        CAST(SUM(ISNULL(ri.TotalTax,0)) AS DECIMAL(10,2)) AS Tax,

        CAST(SUM(ISNULL(ro.TotalAmount,0)) AS DECIMAL(10,2)) AS [Net Total]

      FROM UCS.dbo.RestaurantOrder ro
      INNER JOIN UCS.dbo.RestaurantInvoice ri
        ON ro.OrderId = ri.OrderId

      WHERE ri.InvoiceDate >= '${finalFrom}'
        AND ri.InvoiceDate <= '${finalTo} 23:59:59'

      GROUP BY 
        CONVERT(VARCHAR, ri.InvoiceDate, 103),
        ro.IsTakeAway

      ORDER BY MIN(ri.InvoiceDate)
    `
  };
}


  // ✅ 1.5 Sales Journal (By Sales)
  if (bySales === "Journal") {
    return {
      query: `
        SELECT 
          CONVERT(VARCHAR, sh.LastDayEndDate, 103) AS Date,
          CAST(sh.SubTotal AS DECIMAL(10,2)) AS SubTotal,
          CAST(ISNULL(sh.DiscountAmount, 0) AS DECIMAL(10,2)) AS Discount,
          CAST(ISNULL(sh.ServiceCharge, 0) AS DECIMAL(10,2)) AS [Service Charge],
          CAST(ISNULL(sh.TotalTax, 0) AS DECIMAL(10,2)) AS [Total Tax],
          CAST(ISNULL(sh.Tips, 0) AS DECIMAL(10,2)) AS Tips,
          sh.TotalPax,
          org.GstType,
          CAST(ISNULL(sh.RoundedBy, 0) AS DECIMAL(10,2)) AS [Round Off]
        FROM UCS.dbo.SettlementHeader sh
        INNER JOIN UCS.dbo.vw_Organization org ON sh.BusinessUnitId = org.BusinessUnitId
        WHERE sh.LastDayEndDate >= '${finalFrom}' 
          AND sh.LastDayEndDate <= '${finalTo} 23:59:59'
          AND sh.isDayEnd = 1
        ORDER BY sh.LastDayEndDate
      `
    };
  }

  // ✅ 2. By Item - Month
  if (byItem === "Month") {
    let monthQuery = `
      SELECT 
        vw.TotalDetailLineAmount, 
        vw.OrderDateTime, 
        vw.DishName,
        dgm.DishGroupName,
        cm.CategoryName
      FROM UCS.dbo.Vw_MonthwiseSales vw
      LEFT JOIN UCS.dbo.DishMaster dm ON vw.DishName = dm.Name
      LEFT JOIN UCS.dbo.DishGroupMaster dgm ON dm.DishGroupId = dgm.DishGroupId
      LEFT JOIN UCS.dbo.CategoryMaster cm ON dgm.CategoryId = cm.CategoryId
      WHERE vw.OrderDateTime >= '${finalFrom}' 
        AND vw.OrderDateTime <= '${finalTo} 23:59:59'
    `;

    if (category && category !== "") {
      monthQuery += ` AND cm.CategoryName = '${category}'`;
    }

    if (dishGroup && dishGroup !== "") {
      monthQuery += ` AND dgm.DishGroupName = '${dishGroup}'`;
    }

    return { query: monthQuery };
  }

  // ✅ 3. By Item - Qty
  if (byItem === "Qty") {
    let qtyQuery = `
      SELECT 
        DATEPART(YEAR, vw.OrderDateTime) AS Year,
        DATENAME(MONTH, vw.OrderDateTime) AS Month,
        vw.DishName AS Item,
        dgm.DishGroupName,
        CAST(SUM(vw.TotalDetailLineAmount) AS DECIMAL(10,2)) AS Amount
      FROM UCS.dbo.Vw_MonthwiseSales vw
      LEFT JOIN UCS.dbo.DishMaster dm ON vw.DishName = dm.Name
      LEFT JOIN UCS.dbo.DishGroupMaster dgm ON dm.DishGroupId = dgm.DishGroupId
      LEFT JOIN UCS.dbo.CategoryMaster cm ON dgm.CategoryId = cm.CategoryId
      WHERE vw.OrderDateTime >= '${finalFrom}' 
        AND vw.OrderDateTime <= '${finalTo} 23:59:59'
    `;

    if (category && category !== "") {
      qtyQuery += ` AND cm.CategoryName = '${category}'`;
    }

    if (dishGroup && dishGroup !== "") {
      qtyQuery += ` AND dgm.DishGroupName = '${dishGroup}'`;
    }

    qtyQuery += `
      GROUP BY 
        DATEPART(YEAR, vw.OrderDateTime),
        DATENAME(MONTH, vw.OrderDateTime),
        vw.DishName,
        dgm.DishGroupName
      ORDER BY 
        DATEPART(YEAR, vw.OrderDateTime),
        MIN(vw.OrderDateTime),
        Amount DESC
    `;

    return { query: qtyQuery };
  }

  // ✅ 4. Order Sales - Hourly
  if (orderSales === "Hourly") {
    return {
      query: `
        SELECT 
          CONCAT(
            FORMAT(DATEPART(HOUR, ri.OrderDateTime), '00'), ':00 - ',
            FORMAT(DATEPART(HOUR, ri.OrderDateTime) + 1, '00'), ':00'
          ) AS Hour,
          CAST(SUM(rd.TotalDetailLineAmount) AS DECIMAL(10,2)) AS Amount
        FROM UCS.dbo.RestaurantInvoice ri
        INNER JOIN UCS.dbo.RestaurantOrderDetail rd ON ri.OrderId = rd.OrderId
        WHERE 1=1
          ${dateFilter('ri.OrderDateTime')}
        GROUP BY DATEPART(HOUR, ri.OrderDateTime)
        ORDER BY DATEPART(HOUR, ri.OrderDateTime)
      `
    };
  }

  // ✅ 5. Order Sales - Daywise
  if (orderSales === "Daywise") {
    return {
      query: `
        SELECT 
          CONVERT(VARCHAR, ri.OrderDateTime, 103) AS Date,
          COUNT(DISTINCT ri.OrderId) AS [No of Bills],
          CAST(SUM(rd.Quantity) AS DECIMAL(10,2)) AS Qty,
          CAST(SUM(rd.TotalDetailLineAmount) AS DECIMAL(10,2)) AS Amount
        FROM UCS.dbo.RestaurantInvoice ri
        JOIN UCS.dbo.RestaurantOrderDetail rd ON ri.OrderId = rd.OrderId
        WHERE 1=1
          ${dateFilter('ri.OrderDateTime')}
        GROUP BY CONVERT(VARCHAR, ri.OrderDateTime, 103)
        ORDER BY MIN(ri.OrderDateTime)
      `
    };
  }

  // ✅ 6. Order Sales - Itemwise
  if (orderSales === "Itemwise") {
    const escapedCategory = category ? category.replace(/'/g, "''") : "";
    const escapedDishGroup = dishGroup ? dishGroup.replace(/'/g, "''") : "";

    return {
      query: `
        SELECT 
          dm.Name AS Item,
          SUM(rd.Quantity) AS Qty,
          SUM(rd.TotalDetailLineAmount) AS Amount
        FROM UCS.dbo.RestaurantOrderDetail rd
        JOIN UCS.dbo.DishMaster dm ON rd.DishId = dm.DishId
        JOIN UCS.dbo.RestaurantInvoice ri ON rd.OrderId = ri.OrderId
        LEFT JOIN UCS.dbo.DishGroupMaster dgm ON dm.DishGroupId = dgm.DishGroupId
        LEFT JOIN UCS.dbo.CategoryMaster cm ON dgm.CategoryId = cm.CategoryId
        WHERE 1=1
          ${dateFilter('ri.OrderDateTime')}
          ${category ? `AND cm.CategoryName = '${escapedCategory}'` : ''}
          ${dishGroup ? `AND dgm.DishGroupName = '${escapedDishGroup}'` : ''}
        GROUP BY dm.Name
        ORDER BY Amount DESC
      `
    };
  }

  // ✅ 7. Order Sales - Group
  if (orderSales === "Group") {
    return {
      query: `
        SELECT 
          ISNULL(dgm.DishGroupName, 'Uncategorized') AS [Group],
          SUM(rd.Quantity) AS Qty,
          SUM(rd.TotalDetailLineAmount) AS Amount
        FROM UCS.dbo.RestaurantOrderDetail rd
        JOIN UCS.dbo.DishMaster dm ON rd.DishId = dm.DishId
        JOIN UCS.dbo.RestaurantInvoice ri ON rd.OrderId = ri.OrderId
        LEFT JOIN UCS.dbo.DishGroupMaster dgm ON dm.DishGroupId = dgm.DishGroupId
        WHERE 1=1
          ${dateFilter('ri.OrderDateTime')}
        GROUP BY dgm.DishGroupName
        ORDER BY Amount DESC
      `
    };
  }

  // ✅ 8. Day End - Paymode
  if (dayEnd === "Paymode") {
    return {
      query: `
        SELECT 
          CONVERT(VARCHAR, InvoiceDate, 103) AS Date,
          ROUND(SUM(ItemSales), 2) AS Sales,
          ROUND(SUM(FOC), 2) AS FOC,
          ROUND(SUM(Discount), 2) AS Disc,
          ROUND(SUM(SVC), 2) AS SVC,
          ROUND(SUM(Tax), 2) AS [Tax 7%],
          ROUND(SUM(Tips), 2) AS Tips,
          ROUND(SUM(Rnd), 2) AS Rnd,
          ROUND(SUM(ENT), 2) AS ENT,
          ROUND(SUM(Cash), 2) AS Cash,
          ROUND(SUM(Master), 2) AS Master,
          ROUND(SUM(Visa), 2) AS Visa
        FROM vw_Paymodesales
        WHERE InvoiceDate >= '${finalFrom}' 
          AND InvoiceDate <= '${finalTo} 23:59:59'
        GROUP BY CONVERT(VARCHAR, InvoiceDate, 103)
        ORDER BY MIN(InvoiceDate)
      `
    };
  }

  if (dayEnd === "Terminal") {
    return {
      query: `
        SELECT 
          CONVERT(VARCHAR, ri.InvoiceDate, 103) AS Date,
          ri.TerminalCode,
          ROUND(SUM(ri.TotalAmount), 2) AS Amount
        FROM UCS.dbo.RestaurantInvoice ri
        WHERE ri.InvoiceDate >= '${finalFrom}' 
          AND ri.InvoiceDate <= '${finalTo} 23:59:59'
        GROUP BY 
          CONVERT(VARCHAR, ri.InvoiceDate, 103),
          ri.TerminalCode
        ORDER BY 
          MIN(ri.InvoiceDate),
          ri.TerminalCode
      `
    };
  }

  // ✅ 9. Day End - Sales Journal (SettlementHeader)
  if (dayEnd === "Journal") {
    return {
      query: `
        SELECT 
          CONVERT(VARCHAR, sh.LastDayEndDate, 103) AS Date,
          CAST(sh.SubTotal AS DECIMAL(10,2)) AS SubTotal,
          CAST(ISNULL(sh.DiscountAmount, 0) AS DECIMAL(10,2)) AS Discount,
          CAST(ISNULL(sh.ServiceCharge, 0) AS DECIMAL(10,2)) AS [Service Charge],
          CAST(ISNULL(sh.TotalTax, 0) AS DECIMAL(10,2)) AS [Total Tax],
          CAST(ISNULL(sh.Tips, 0) AS DECIMAL(10,2)) AS Tips,
          sh.TotalPax,
          org.GstType,
          CAST(ISNULL(sh.RoundedBy, 0) AS DECIMAL(10,2)) AS [Round Off]
        FROM UCS.dbo.SettlementHeader sh
        INNER JOIN UCS.dbo.vw_Organization org ON sh.BusinessUnitId = org.BusinessUnitId
        WHERE sh.LastDayEndDate >= '${finalFrom}' 
          AND sh.LastDayEndDate <= '${finalTo} 23:59:59'
          AND sh.isDayEnd = 1
        ORDER BY sh.LastDayEndDate
      `
    };
  }

  // ✅ 10. Day End - Sales Journal Summary (Crystal Report Style)
  if (dayEnd === "JournalSummary") {
    return {
      query: `
        SELECT 
          CONVERT(VARCHAR, sh.LastDayEndDate, 103) AS Date,
          CAST(SUM(sh.SubTotal) AS DECIMAL(10,2)) AS [Sub Total],
          CAST(SUM(ISNULL(sh.DiscountAmount, 0)) AS DECIMAL(10,2)) AS Discount,
          CAST(SUM(ISNULL(sh.ServiceCharge, 0)) AS DECIMAL(10,2)) AS [Service Charge],
          CAST(SUM(sh.SubTotal) - SUM(ISNULL(sh.DiscountAmount, 0)) + SUM(ISNULL(sh.ServiceCharge, 0)) AS DECIMAL(10,2)) AS [Gross Total],
          CAST(SUM(ISNULL(sh.TotalTax, 0)) AS DECIMAL(10,2)) AS [Total Tax],
          CAST(SUM(ISNULL(sh.RoundedBy, 0)) AS DECIMAL(10,2)) AS [Round],
          CAST(SUM(sh.SubTotal) - SUM(ISNULL(sh.DiscountAmount, 0)) + SUM(ISNULL(sh.ServiceCharge, 0)) + SUM(ISNULL(sh.TotalTax, 0)) + SUM(ISNULL(sh.RoundedBy, 0)) AS DECIMAL(10,2)) AS [Net Total]
        FROM UCS.dbo.SettlementHeader sh
        WHERE sh.LastDayEndDate >= '${finalFrom}' 
          AND sh.LastDayEndDate <= '${finalTo} 23:59:59'
        GROUP BY CONVERT(VARCHAR, sh.LastDayEndDate, 103)
        ORDER BY MIN(sh.LastDayEndDate)
      `
    };
  }

  // ✅ 11. Day End - Transaction Report
  if (dayEnd === "Transaction") {
    return {
      query: `
        SELECT 
          TransactionMode,
          CAST(SUM(Amount) AS DECIMAL(10,2)) AS Amount
        FROM UCS.dbo.TransactionMaster
        WHERE isSettlement = 1
          AND TransactionDate >= '${finalFrom}' 
          AND TransactionDate <= '${finalTo} 23:59:59'
        GROUP BY TransactionMode
        
        UNION ALL
        
        SELECT 
          'No Transactions Found' AS TransactionMode,
          0 AS Amount
        WHERE NOT EXISTS (
          SELECT 1 FROM UCS.dbo.TransactionMaster
          WHERE isSettlement = 1
            AND TransactionDate >= '${finalFrom}' 
            AND TransactionDate <= '${finalTo} 23:59:59'
        )
      `
    };
  }

  // ✅ Default - Daywise report
  return {
    query: `
      SELECT 
        CONVERT(VARCHAR, ri.OrderDateTime, 103) AS Date,
        COUNT(DISTINCT ri.OrderId) AS [No of Bills],
        CAST(SUM(rd.Quantity) AS DECIMAL(10,2)) AS Qty,
        CAST(SUM(rd.TotalDetailLineAmount) AS DECIMAL(10,2)) AS Amount
      FROM UCS.dbo.RestaurantInvoice ri
      JOIN UCS.dbo.RestaurantOrderDetail rd ON ri.OrderId = rd.OrderId
      WHERE 1=1
        ${dateFilter('ri.OrderDateTime')}
      GROUP BY CONVERT(VARCHAR, ri.OrderDateTime, 103)
      ORDER BY MIN(ri.OrderDateTime)
    `
  };
};

// ✅ GST REPORT API - Get JSON data
router.get("/gst-report-data", async (req, res) => {
  try {
     const pool = await poolPromise; 
    let { fromDate, toDate } = req.query;

    console.log("=== GST REPORT CALLED ===");
    console.log("From Date:", fromDate);
    console.log("To Date:", toDate);

    if (!fromDate || !toDate) {
      return res.status(400).json({ error: "fromDate and toDate are required" });
    }

    const startDate = new Date(fromDate);
    const endDate = new Date(toDate);
    endDate.setDate(endDate.getDate() + 1);
    
    const formattedStartDate = startDate.toISOString().split('T')[0];
    const formattedEndDate = endDate.toISOString().split('T')[0];

    const query = `
      SELECT 
        CONVERT(VARCHAR, InvoiceDate, 103) AS Date,
        ROUND(SUM(TotalLineItemAmount), 2) AS TotalSales,
        ROUND(SUM(TotalTax), 2) AS TotalTax
      FROM UCS.dbo.RestaurantInvoice
      WHERE CAST(InvoiceDate AS DATE) >= CAST('${formattedStartDate}' AS DATE)
        AND CAST(InvoiceDate AS DATE) < CAST('${formattedEndDate}' AS DATE)
      GROUP BY CONVERT(VARCHAR, InvoiceDate, 103)
      ORDER BY MIN(InvoiceDate)
    `;

    console.log("Query:", query);

    const result = await pool.request().query(query);
    const rawData = result.recordset || [];

    console.log("Data found:", rawData.length);

    const grandTotalSales = rawData.reduce((sum, row) => sum + (row.TotalSales || 0), 0);
    const grandTotalTax = rawData.reduce((sum, row) => sum + (row.TotalTax || 0), 0);

    res.json({
      sales: rawData,
      columns: ['Date', 'Total Sales', 'Total Tax'],
      grandTotal: grandTotalSales
    });

  } catch (err) {
    console.error("GST Report Error:", err);
    res.status(500).json({ error: err.message });
  }
});

// ✅ GST PDF DOWNLOAD
router.get("/download-gst-pdf", async (req, res) => {
  try {
    const pool = await poolPromise;
    const company = await getCompanyDetails();
    const logoBase64 = await getLogoBase64();
    let { fromDate, toDate } = req.query;

    if (!fromDate || !toDate) {
      return res.status(400).send("fromDate and toDate are required");
    }

    const toDateObj = new Date(toDate);
    const nextDay = new Date(toDateObj);
    nextDay.setDate(nextDay.getDate() + 1);
    const toDateNextDay = nextDay.toISOString().split('T')[0];

    const query = `
      SELECT 
        CONVERT(VARCHAR, InvoiceDate, 103) AS Date,
        ROUND(SUM(TotalLineItemAmount), 2) AS TotalSales,
        ROUND(SUM(TotalTax), 2) AS TotalTax
      FROM UCS.dbo.RestaurantInvoice
      WHERE InvoiceDate >= '${fromDate}'
        AND InvoiceDate < '${toDateNextDay}'
      GROUP BY CONVERT(VARCHAR, InvoiceDate, 103)
      ORDER BY MIN(InvoiceDate)
    `;

    const result = await pool.request().query(query);
    const rawData = result.recordset || [];

    if (rawData.length === 0) {
      return res.status(404).send("No data found for the selected criteria");
    }

    const currentDate = new Date().toLocaleDateString('en-GB');
    const currentTime = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
    const currentDateTime = `${currentDate}, ${currentTime}`;

    const grandTotalSales = rawData.reduce((sum, row) => sum + (row.TotalSales || 0), 0);
    const grandTotalTax = rawData.reduce((sum, row) => sum + (row.TotalTax || 0), 0);

    const addressParts = [];
    if (company.Address1_Line1) addressParts.push(company.Address1_Line1);
    if (company.Address1_Line2) addressParts.push(company.Address1_Line2);
    if (company.Address1_City) addressParts.push(company.Address1_City);
    if (company.Address1_State) addressParts.push(company.Address1_State);
    let fullAddress = addressParts.join(", ");
    if (company.Address1_PostalCode) {
      fullAddress = fullAddress ? `${fullAddress} ${company.Address1_PostalCode}` : company.Address1_PostalCode;
    }

    const companyName = company.Name || "AL-HAZIMA RESTAURANT PTE LTD";
    const defaultAddress = "No 4, Cheong Chin Nam Road, SINGAPORE 599729";

    const formatCurrency = (value) => {
      if (value === undefined || value === null) return '0.00';
      return value.toLocaleString('en-SG', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
      });
    };

    const html = `<!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <title>GST Report</title>
      <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body { font-family: 'Cambria', 'Times New Roman', serif; font-size: 11px; color: #333; background: white; padding: 20px; }
        .header-table { width: 100%; margin-bottom: 20px; padding-bottom: 10px; border-bottom: 2px solid #1a3c5a; }
        .header-table td { border: none; padding: 0; }
        .logo-cell { width: 120px; text-align: left; vertical-align: middle; }
        .logo-cell img { max-height: 60px; max-width: 100px; object-fit: contain; }
        .company-cell { text-align: center; vertical-align: middle; }
        .company-name { font-size: 16px; font-weight: 800; color: #1a3c5a; text-transform: uppercase; }
        .company-address { font-size: 10px; color: #555; margin-top: 5px; }
        .spacer-cell { width: 120px; }
        .report-title { text-align: center; font-size: 16px; font-weight: 800; color: #1a3c5a; margin: 10px 0 5px; text-transform: uppercase; }
        .report-subtitle { text-align: center; font-size: 11px; color: #555; margin-bottom: 20px; }
        .data-table { width: 100%; border-collapse: collapse; font-size: 10px; margin-top: 10px; }
        .data-table th { 
          background-color: #1a3c5a; 
          color: white; 
          padding: 8px 10px; 
          text-align: center; 
          border: 1px solid #2a4c6a; 
          font-weight: 600;
        }
        .data-table td { 
          border: 1px solid #e0e0e0; 
          padding: 6px 10px; 
        }
        .data-table td:first-child { text-align: left; }
        .data-table td:not(:first-child) { text-align: right; }
        .data-table tr:nth-child(even) { background-color: #f9f9f9; }
        .grand-total-row td { 
          background-color: #eef2f8; 
          font-weight: 700; 
          border-top: 2px solid #1a3c5a; 
        }
      </style>
    </head>
    <body>
      <table class="header-table">
        <tr><td class="logo-cell">${logoBase64 ? `<img src="${logoBase64}" alt="Company Logo">` : ''}</td>
        <td class="company-cell"><div class="company-name">${companyName}</div><div class="company-address">${fullAddress || defaultAddress}</div></td>
        <td class="spacer-cell"></td>
      </table>
      <div class="report-title">GST REPORT</div>
      <div class="report-subtitle">As on ${fromDate} to ${toDate}</div>
      
      <table class="data-table">
        <thead>
          <tr><th>DATE</th><th>TOTAL SALES (S$)</th><th>TOTAL TAX (S$)</th></tr>
        </thead>
        <tbody>
          ${rawData.map(row => `
            <tr>
              <td>${row.Date || '-'}</td>
              <td>${formatCurrency(row.TotalSales)}</td>
              <td>${formatCurrency(row.TotalTax)}</td>
            </tr>
          `).join("")}
        </tbody>
        <tfoot>
  <tr class="grand-total-row">
    <td style="text-align: right;"><strong>TOTAL</strong></td>
    <td style="text-align: right;"><strong>${formatCurrency(grandTotalSales)}</strong></td>
    <td style="text-align: right;"><strong>${formatCurrency(grandTotalTax)}</strong></td>
  </tr>
</tfoot>
      </table>
    </body>
    </html>`;

    const pdfOptions = { 
      format: 'A4', 
      border: { top: '0.5cm', right: '0.5cm', bottom: '1.2cm', left: '0.5cm' }, 
      footer: {
        height: "12mm",
        contents: {
          default: `
            <div style="border-top: 1px solid #eee; padding-top: 5px; font-family: 'Cambria', 'Times New Roman', serif;">
              <div style="text-align: center; font-size: 8px; color: #888; margin-bottom: 3px;">*** System Generated Report ***</div>
              <div style="text-align: center; font-size: 8px; color: #aaa;">Powered by Unipro</div>
            </div>
          `
        }
      },
      printBackground: true 
    };
    pdf.create(html, pdfOptions).toStream((err, stream) => {
      if (err) return res.status(500).send(err.message);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="gst_report.pdf"');
      stream.pipe(res);
    });
  } catch (err) {
    console.error("GST PDF Error:", err);
    res.status(500).send(err.message);
  }
});

// ✅ API for table data
router.get("/salesreport", async (req, res) => {
  try {
    let { fromDate, toDate } = req.query;

    if (fromDate && toDate && fromDate > toDate) {
      [fromDate, toDate] = [toDate, fromDate];
    }

    const pool = await poolPromise;
    const config = getReportQuery({
      orderSales: req.query.orderSales,
      dayEnd: req.query.dayEnd,
      bySales: req.query.bySales,
      byItem: req.query.byItem,
      fromDate: req.query.fromDate,
      toDate: req.query.toDate,
      category: req.query.category,
      dishGroup: req.query.dishGroup
    });

    const result = await pool.request().query(config.query);

    // Process BusinessType report to insert Day Total rows
    if (req.query.bySales === "BusinessType" && result.recordset && result.recordset.length > 0) {
      const processed = [];
      let currentDate = null;
      let daySubTotal = 0;
      let dayDiscount = 0;
      let dayServiceCharge = 0;
      let dayTax = 0;
      let dayNetTotal = 0;

      result.recordset.forEach((row) => {
        const rowDate = row.Date;
        const subTotal = parseFloat(row['Sub Total']) || 0;
        const discount = parseFloat(row.Discount) || 0;
        const svc = parseFloat(row.ServiceCharge) || 0;
        const tax = parseFloat(row.Tax) || 0;
        const netTotal = parseFloat(row['Net Total']) || 0;

        if (currentDate !== rowDate) {
          if (currentDate !== null) {
            processed.push({
              Date: currentDate,
              Type: "Day Total",
              "Sub Total": daySubTotal,
              Discount: dayDiscount,
              ServiceCharge: dayServiceCharge,
              Tax: dayTax,
              "Net Total": dayNetTotal,
              isTotalRow: true
            });
          }
          currentDate = rowDate;
          daySubTotal = 0;
          dayDiscount = 0;
          dayServiceCharge = 0;
          dayTax = 0;
          dayNetTotal = 0;
        }

        processed.push({
          ...row,
          isTotalRow: false
        });

        daySubTotal += subTotal;
        dayDiscount += discount;
        dayServiceCharge += svc;
        dayTax += tax;
        dayNetTotal += netTotal;
      });

      if (currentDate !== null) {
        processed.push({
          Date: currentDate,
          Type: "Day Total",
          "Sub Total": daySubTotal,
          Discount: dayDiscount,
          ServiceCharge: dayServiceCharge,
          Tax: dayTax,
          "Net Total": dayNetTotal,
          isTotalRow: true
        });
      }
      result.recordset = processed;
    }

    let grandTotal = null;
    if (req.query.orderSales === "Hourly") {
      grandTotal = result.recordset.reduce((sum, row) => sum + (row.Amount || 0), 0);
    }
    if (req.query.bySales === "Journal") {
      grandTotal = result.recordset.reduce((sum, row) => sum + (row.SubTotal || 0), 0);
    }
    if (req.query.dayEnd === "Journal") {
      grandTotal = result.recordset.reduce((sum, row) => sum + (row.SubTotal || 0), 0);
    }
    if (req.query.dayEnd === "JournalSummary") {
      grandTotal = result.recordset.reduce((sum, row) => sum + (row['Net Total'] || 0), 0);
    }
    if (req.query.dayEnd === "Transaction") {
      grandTotal = result.recordset.reduce((sum, row) => sum + (row.Amount || 0), 0);
    }

    const columns = result.recordset.length > 0 
      ? Object.keys(result.recordset[0]).filter(col => col !== 'isTotalRow') 
      : [];

    return res.json({
      sales: result.recordset,
      columns: columns,
      grandTotal: grandTotal
    });

  } catch (err) {
    console.error("Error:", err);
    return res.status(500).json({ error: err.message });
  }
});

// ✅ API for company info
router.get("/company-info", async (req, res) => {
  try {
    const company = await getCompanyDetails();
    res.json(company);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ✅ API for Categories
router.get("/categories", async (req, res) => {
  try {
    const pool = await poolPromise;
    const result = await pool.request().query(`
      SELECT 
        CategoryId,
        CategoryName
      FROM UCS.dbo.CategoryMaster 
      WHERE CategoryName IS NOT NULL AND CategoryName != ''
        AND isActive = 1
      ORDER BY SortCode, CategoryName
    `);
    res.json(result.recordset);
  } catch (err) {
    console.error("Categories error:", err);
    res.status(500).json([]);
  }
});

// ✅ API for Dish Groups - FIXED (using actual table)
router.get("/dishgroups", async (req, res) => {
  try {
    const { categoryId } = req.query;
    const pool = await poolPromise;

    let query = `
      SELECT DISTINCT 
        dgm.DishGroupId,
        dgm.DishGroupName
      FROM UCS.dbo.DishGroupMaster dgm
      WHERE dgm.DishGroupName IS NOT NULL 
        AND dgm.DishGroupName != ''
        AND dgm.isActive = 1
    `;

    if (categoryId && categoryId !== "" && categoryId !== "undefined" && categoryId !== "null") {
      query += ` AND dgm.CategoryId = '${categoryId}'`;
    }

    query += ` ORDER BY dgm.DishGroupName`;

    const result = await pool.request().query(query);
    res.json(result.recordset.map(r => r.DishGroupName));

  } catch (err) {
    console.error("DishGroups error:", err);
    res.status(500).json([]);
  }
});

// ✅ API: Category LOV with all details
router.get("/category-lov", async (req, res) => {
  try {
    const pool = await poolPromise;
    const result = await pool.request().query(`
      SELECT 
        CategoryId,
        CategoryCode,
        CategoryName,
        ShortName,
        BackColor,
        ForeColor,
        isKitchenPrint,
        isDiscountAllowed,
        isServiceCharge,
        isActive
      FROM UCS.dbo.CategoryMaster
      WHERE isActive = 1
      ORDER BY SortCode, CategoryName
    `);
    res.json({
      success: true,
      data: result.recordset
    });
  } catch (err) {
    console.error("Category LOV error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ✅ API: DishGroup LOV with all details
router.get("/dishgroup-lov", async (req, res) => {
  try {
    const { categoryId } = req.query;
    const pool = await poolPromise;

    let query = `
      SELECT 
        dgm.DishGroupId,
        dgm.DishGroupCode,
        dgm.DishGroupName,
        dgm.ShortName,
        dgm.SortCode,
        dgm.KitchenSortCode,
        dgm.BackColor,
        dgm.ForeColor,
        dgm.isActive,
        cm.CategoryId,
        cm.CategoryName
      FROM UCS.dbo.DishGroupMaster dgm
      LEFT JOIN UCS.dbo.CategoryMaster cm ON dgm.CategoryId = cm.CategoryId
      WHERE dgm.isActive = 1
    `;

    if (categoryId && categoryId !== "") {
      query += ` AND dgm.CategoryId = '${categoryId}'`;
    }

    query += ` ORDER BY dgm.KitchenSortCode, dgm.DishGroupName`;

    const result = await pool.request().query(query);
    res.json({
      success: true,
      data: result.recordset
    });
  } catch (err) {
    console.error("DishGroup LOV error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ✅ DIRECT PDF DOWNLOAD using html-pdf - GST REPORT STYLE (Table Footer Total)
router.get("/download-pdf", async (req, res) => {
  try {
    console.log("=== DOWNLOAD PDF CALLED ===");
    console.log("byItem:", req.query.byItem);
    console.log("orderSales:", req.query.orderSales);
    console.log("dayEnd:", req.query.dayEnd);
    console.log("bySales:", req.query.bySales);
    
    const pool = await poolPromise;
    const config = getReportQuery(req.query);
    const company = await getCompanyDetails();
    const logoBase64 = await getLogoBase64();
    const result = await pool.request().query(config.query);
    const rawData = result.recordset || [];

    if (rawData.length === 0) {
      return res.status(404).send("No data found for the selected criteria");
    }

    const fromDate = req.query.fromDate || "";
    const toDate = req.query.toDate || "";
    const currentDate = new Date().toLocaleDateString('en-GB');
    const currentTime = new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
    const currentDateTime = `${currentDate}, ${currentTime}`;

    let reportTitle = "SALES REPORT";
    let displayColumns = [];
    let mappedData = [];

    // Determine report type (same as before)
    if (req.query.orderSales === "Hourly") {
      reportTitle = "HOURLY SALES REPORT";
      displayColumns = ['Hour', 'Amount'];
      mappedData = rawData.map(row => ({ Hour: row.Hour, Amount: row.Amount }));
    }
    else if (req.query.orderSales === "Daywise") {
      reportTitle = "DAYWISE SALES REPORT";
      displayColumns = ['Date', 'No of Bills', 'Qty', 'Amount'];
      mappedData = rawData;
    }
    else if (req.query.orderSales === "Itemwise") {
      reportTitle = "ITEMWISE SALES REPORT";
      displayColumns = ['Item', 'Qty', 'Amount'];
      mappedData = rawData;
    }
    else if (req.query.orderSales === "Group") {
      reportTitle = "GROUP WISE SALES REPORT";
      displayColumns = ['Group', 'Qty', 'Amount'];
      mappedData = rawData;
    }
    else if (req.query.byItem === "Month") {
  reportTitle = "MONTH WISE SALES REPORT";
  displayColumns = ['Date', 'DishName', 'Amount', 'DishGroup', 'Category'];
  
  const formatDate = (dateValue) => {
    if (!dateValue) return '-';
    try {
      const d = new Date(dateValue);
      if (isNaN(d.getTime())) return dateValue;
      return `${d.getDate().toString().padStart(2, '0')}/${(d.getMonth() + 1).toString().padStart(2, '0')}/${d.getFullYear()}`;
    } catch(e) {
      return dateValue;
    }
  };
  
  mappedData = rawData.map(row => ({
    Date: formatDate(row.OrderDateTime),
    DishName: row.DishName || '-',
    Amount: Number(row.TotalDetailLineAmount) || 0,
    DishGroup: row.DishGroupName || '-',
    Category: row.CategoryName || '-'
  }));
}
   else if (req.query.byItem === "Qty") {
  reportTitle = "QUANTITY WISE SALES REPORT";
  displayColumns = ['Year', 'Month', 'Item', 'DishGroup', 'Amount'];
  mappedData = rawData.map(row => ({
    Year: row.Year || '-',
    Month: row.Month || '-',
    Item: row.Item || '-',
    DishGroup: row.DishGroupName || '-',
    Amount: Number(row.Amount) || 0
  }));
}
    else if (req.query.bySales === "Summary") {
      reportTitle = "SALES SUMMARY REPORT";
      displayColumns = ['Date', 'Sales', 'FOC', 'Disc', 'SVC', 'Tax 7%', 'Tips', 'Rnd', 'ENT', 'Cash', 'Master', 'Visa'];
      mappedData = rawData;
    }
    else if (req.query.bySales === "BusinessType") {
      reportTitle = "Sales By Businesstype Report";
      displayColumns = ['Type', 'Sub Total', 'Discount', 'ServiceCharge', 'Tax', 'Net Total'];
      
      const processedData = [];
      let currentDate = null;
      let daySubTotal = 0;
      let dayDiscount = 0;
      let dayServiceCharge = 0;
      let dayTax = 0;
      let dayNetTotal = 0;
      
      rawData.forEach((row) => {
        const rowDate = row.Date;
        const subTotal = parseFloat(row['Sub Total']) || 0;
        const discount = parseFloat(row.Discount) || 0;
        const svc = parseFloat(row.ServiceCharge) || 0;
        const tax = parseFloat(row.Tax) || 0;
        const netTotal = parseFloat(row['Net Total']) || 0;
        
        if (currentDate !== rowDate) {
          if (currentDate !== null) {
            processedData.push({
              Date: currentDate,
              Type: "Day Total",
              "Sub Total": daySubTotal,
              Discount: dayDiscount,
              ServiceCharge: dayServiceCharge,
              Tax: dayTax,
              "Net Total": dayNetTotal,
              isTotalRow: true
            });
          }
          currentDate = rowDate;
          daySubTotal = 0;
          dayDiscount = 0;
          dayServiceCharge = 0;
          dayTax = 0;
          dayNetTotal = 0;
        }
        
        processedData.push({
          ...row,
          isTotalRow: false
        });
        
        daySubTotal += subTotal;
        dayDiscount += discount;
        dayServiceCharge += svc;
        dayTax += tax;
        dayNetTotal += netTotal;
      });
      
      if (currentDate !== null) {
        processedData.push({
          Date: currentDate,
          Type: "Day Total",
          "Sub Total": daySubTotal,
          Discount: dayDiscount,
          ServiceCharge: dayServiceCharge,
          Tax: dayTax,
          "Net Total": dayNetTotal,
          isTotalRow: true
        });
      }
      
      mappedData = processedData;
    }
    else if (req.query.bySales === "Journal") {
      reportTitle = "SALES JOURNAL REPORT";
      displayColumns = ['Date', 'SubTotal', 'Discount', 'Service Charge', 'Total Tax', 'Tips', 'TotalPax', 'GstType', 'Round Off'];
      mappedData = rawData;
    }
    else if (req.query.dayEnd === "Paymode") {
      reportTitle = "PAYMODE COLLECTION REPORT";
      displayColumns = ['Date', 'Sales', 'FOC', 'Disc', 'SVC', 'Tax 7%', 'Tips', 'Rnd', 'ENT', 'Cash', 'Master', 'Visa'];
      mappedData = rawData.map(row => ({
        Date: row.Date || row.InvoiceDate || '',
        Sales: Number(row.Sales || row.ItemSales || 0),
        FOC: Number(row.FOC || 0),
        Disc: Number(row.Disc || row.Discount || 0),
        SVC: Number(row.SVC || 0),
        'Tax 7%': Number(row.Tax || row['Tax 7%'] || 0),
        Tips: Number(row.Tips || 0),
        Rnd: Number(row.Rnd || 0),
        ENT: Number(row.ENT || 0),
        Cash: Number(row.Cash || 0),
        Master: Number(row.Master || 0),
        Visa: Number(row.Visa || 0)
      }));
    }
    else if (req.query.dayEnd === "Journal") {
      reportTitle = "SALES JOURNAL REPORT";
      displayColumns = ['Date', 'SubTotal', 'Discount', 'Service Charge', 'Total Tax', 'Tips', 'TotalPax', 'GstType', 'Round Off'];
      mappedData = rawData;
    }
    else if (req.query.dayEnd === "Terminal") {
      reportTitle = "TERMINAL SALES REPORT";
      
      const processedData = [];
      let currentDate = null;
      let dayTotal = 0;
      let grandTotalAmount = 0;
      
      rawData.forEach((row, index) => {
        const rowDate = row.Date;
        const amount = parseFloat(row.Amount) || 0;
        
        if (currentDate !== rowDate) {
          if (currentDate !== null) {
            processedData.push({
              Date: " DAY TOTAL ",
              TerminalCode: "",
              Amount: dayTotal,
              isTotalRow: true
            });
          }
          currentDate = rowDate;
          dayTotal = 0;
        }
        
        processedData.push({
          Date: rowDate,
          TerminalCode: row.TerminalCode,
          Amount: amount,
          isTotalRow: false
        });
        
        dayTotal += amount;
        grandTotalAmount += amount;
      });
      
      if (currentDate !== null) {
        processedData.push({
          Date: " DAY TOTAL ",
          TerminalCode: "",
          Amount: dayTotal,
          isTotalRow: true
        });
      }
      
      displayColumns = ['Date', 'TerminalCode', 'Amount'];
      mappedData = processedData;
    }
    else if (req.query.dayEnd === "Transaction") {
      reportTitle = "TRANSACTION REPORT";
      displayColumns = ['TransactionMode', 'Amount'];
      mappedData = rawData.map(row => ({
        TransactionMode: row.TransactionMode,
        Amount: Number(row.Amount || 0)
      }));
    }
    else {
      displayColumns = Object.keys(rawData[0]);
      mappedData = rawData;
    }

    const addressParts = [];
    if (company.Address1_Line1) addressParts.push(company.Address1_Line1);
    if (company.Address1_Line2) addressParts.push(company.Address1_Line2);
    if (company.Address1_City) addressParts.push(company.Address1_City);
    if (company.Address1_State) addressParts.push(company.Address1_State);
    let fullAddress = addressParts.join(", ");
    if (company.Address1_PostalCode) {
      fullAddress = fullAddress ? `${fullAddress} - ${company.Address1_PostalCode}` : company.Address1_PostalCode;
    }

    const companyName = company.Name || "AL-HAZIMA RESTAURANT PTE LTD";
    const companyPhone = company.Address1_Telephone1 || "65130000";
    const defaultAddress = "No 4, Cheong Chin Nam Road, SINGAPORE - 599729";

    // ✅ Get numeric columns for total calculation
    const textColumns = ['Month', 'Item', 'DishGroupName', 'CategoryName', 'GstType', 'Hour', 'Group', 'TransactionMode', 'Date', 'TerminalCode', 'DishName', 'OrderDateTime', 'TotalDetailLineAmount', 'Year', 'No of Bills', 'Qty'];
    const numericColumns = displayColumns.slice(1).filter(col => !textColumns.includes(col));
    
    // ✅ Calculate grand totals - FIXED
const grandTotals = [];
for (let i = 0; i < numericColumns.length; i++) {
  const col = numericColumns[i];
  let sum = 0;
  for (let j = 0; j < mappedData.length; j++) {
    if (mappedData[j].isTotalRow) continue; // Skip Day Total rows!
    const val = mappedData[j][col];
    if (typeof val === 'number') {
      sum += val;
    } else if (val && !isNaN(Number(val))) {
      sum += Number(val);
    }
  }
  grandTotals.push(sum.toFixed(2));
}

// Debug log
console.log("Numeric columns:", numericColumns);
console.log("Grand totals:", grandTotals);
    // ✅ Build table rows
    let tableRows = '';
    if (req.query.bySales === "BusinessType") {
      let currentDate = null;
      mappedData.forEach(row => {
        if (row.isTotalRow) {
          tableRows += `
            <tr style="font-weight: bold; border-top: 1.5px solid #000; border-bottom: 1.5px solid #000; background-color: #ffffff;">
              <td style="text-align: left; padding: 6px 10px; border: 1px solid #e0e0e0;"><strong>Day Total</strong></td>
              <td style="text-align: right; padding: 6px 10px; border: 1px solid #e0e0e0;"><strong>${row['Sub Total'].toFixed(2)}</strong></td>
              <td style="text-align: right; padding: 6px 10px; border: 1px solid #e0e0e0;"><strong>${row.Discount.toFixed(2)}</strong></td>
              <td style="text-align: right; padding: 6px 10px; border: 1px solid #e0e0e0;"><strong>${row.ServiceCharge.toFixed(2)}</strong></td>
              <td style="text-align: right; padding: 6px 10px; border: 1px solid #e0e0e0;"><strong>${row.Tax.toFixed(2)}</strong></td>
              <td style="text-align: right; padding: 6px 10px; border: 1px solid #e0e0e0;"><strong>${row['Net Total'].toFixed(2)}</strong></td>
            </tr>
          `;
        } else {
          if (currentDate !== row.Date) {
            currentDate = row.Date;
            tableRows += `
              <tr style="background-color: #ffffff; font-weight: bold;">
                <td colspan="6" style="text-align: left; padding: 6px 10px; border: 1px solid #e0e0e0; font-size: 11px;">
                  <strong>Date &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; ${row.Date}</strong>
                </td>
              </tr>
            `;
          }
          tableRows += `
            <tr>
              <td style="text-align: left; padding: 6px 10px; border: 1px solid #e0e0e0;">${row.Type || '-'}</td>
              <td style="text-align: right; padding: 6px 10px; border: 1px solid #e0e0e0;">${row['Sub Total'].toFixed(2)}</td>
              <td style="text-align: right; padding: 6px 10px; border: 1px solid #e0e0e0;">${row.Discount.toFixed(2)}</td>
              <td style="text-align: right; padding: 6px 10px; border: 1px solid #e0e0e0;">${row.ServiceCharge.toFixed(2)}</td>
              <td style="text-align: right; padding: 6px 10px; border: 1px solid #e0e0e0;">${row.Tax.toFixed(2)}</td>
              <td style="text-align: right; padding: 6px 10px; border: 1px solid #e0e0e0;">${row['Net Total'].toFixed(2)}</td>
            </tr>
          `;
        }
      });
    } else {
      mappedData.forEach(row => {
        tableRows += `
          <tr>
            ${displayColumns.map((col, idx) => {
              let val = row[col];
              const isNumber = typeof val === 'number';
              const alignment = idx === 0 ? 'left' : 'right';
              return `<td style="text-align: ${alignment}; padding: 6px 10px; border: 1px solid #e0e0e0;">${isNumber ? val.toFixed(2) : (val || '-')}</td>`;
            }).join("")}
          </tr>
        `;
      });
    }

    const html = `<!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <title>${reportTitle}</title>
      <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body { font-family: 'Cambria', 'Times New Roman', serif; font-size: 11px; color: #333; background: white; padding: 20px; }
        .header-table { width: 100%; margin-bottom: 20px; padding-bottom: 10px; border-bottom: 2px solid #1a3c5a; }
        .header-table td { border: none; padding: 0; }
        .logo-cell { width: 120px; text-align: left; vertical-align: middle; }
        .logo-cell img { max-height: 60px; max-width: 100px; object-fit: contain; }
        .company-cell { text-align: center; vertical-align: middle; }
        .company-name { font-size: 16px; font-weight: 800; color: #1a3c5a; text-transform: uppercase; }
        .company-address { font-size: 10px; color: #555; margin-top: 5px; }
        .company-phone { font-size: 10px; color: #666; margin-top: 3px; }
        .spacer-cell { width: 120px; }
        .report-title { text-align: center; font-size: 16px; font-weight: 800; color: #1a3c5a; margin: 10px 0 5px; text-transform: uppercase; }
        .report-subtitle { text-align: center; font-size: 11px; color: #555; margin-bottom: 20px; }
        .data-table { width: 100%; border-collapse: collapse; font-size: 10px; margin-top: 10px; }
        .data-table th { 
          background-color: #1a3c5a; 
          color: white; 
          padding: 8px 10px; 
          text-align: center; 
          border: 1px solid #2a4c6a; 
          font-weight: 600;
        }
        .data-table td { 
          border: 1px solid #e0e0e0; 
          padding: 6px 10px; 
        }
        .data-table tr:nth-child(even) { background-color: #f9f9f9; }
        .total-row td { 
          background-color: #eef2f8; 
          font-weight: 700; 
          border-top: 2px solid #1a3c5a; 
        }
        @media print {
          body { padding: 0; margin: 0; }
          .data-table th { background-color: #1a3c5a !important; color: white !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .data-table tr:nth-child(even) { background-color: #f9f9f9 !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .total-row td { background-color: #eef2f8 !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
        }
      </style>
    </head>
    <body>
      <table class="header-table">
        <tr><td class="logo-cell">${logoBase64 ? `<img src="${logoBase64}" alt="Company Logo">` : ''}</td>
        <td class="company-cell"><div class="company-name">${companyName}</div><div class="company-address">${fullAddress || defaultAddress}</div><div class="company-phone">Phone: ${companyPhone}</div></td>
        <td class="spacer-cell">${logoBase64 ? '' : ''}</td>
      </table>
      <div class="report-title">${reportTitle}</div>
      <div class="report-subtitle">Period: ${fromDate} to ${toDate} | Printed: ${currentDateTime}</div>
      
      <table class="data-table">
        <thead>
          <tr>${displayColumns.map(col => `<th>${col === 'ServiceCharge' ? 'Service Charge' : col}</th>`).join("")}</tr>
        </thead>
        <tbody>
          ${tableRows}
          ${(() => {
            const label = req.query.bySales === "BusinessType" ? "Grand Total" : "TOTAL";
            let totalCells = `<td style="text-align: right; font-weight: bold; padding: 6px 10px; border: 1px solid #e0e0e0; background-color: #eef2f8;"><strong>${label}</strong></td>`;
            for (let i = 1; i < displayColumns.length; i++) {
              const colName = displayColumns[i];
              const isNumeric = numericColumns.includes(colName);
              if (isNumeric) {
                const idx = numericColumns.indexOf(colName);
                const totalValue = grandTotals[idx] || '0.00';
                totalCells += `<td style="text-align: right; font-weight: bold; padding: 6px 10px; border: 1px solid #e0e0e0; background-color: #eef2f8;">${totalValue}</td>`;
              } else {
                totalCells += `<td style="text-align: right; padding: 6px 10px; border: 1px solid #e0e0e0; background-color: #eef2f8;">&nbsp;</td>`;
              }
            }
            return `<tr class="total-row">${totalCells}</tr>`;
          })()}
        </tbody>
      </table>
    </body>
    </html>`;
    const pdfOptions = {
      format: 'A4',
      border: {
        top: '0.8cm',
        right: '0.5cm',
        bottom: '1.2cm',
        left: '0.5cm'
      },
      footer: {
        height: "12mm",
        contents: {
          default: `
            <div style="border-top: 1px solid #eee; padding-top: 5px; font-family: 'Cambria', 'Times New Roman', serif;">
              <div style="text-align: center; font-size: 8px; color: #888; margin-bottom: 3px;">*** System Generated Report ***</div>
              <div style="text-align: center; font-size: 8px; color: #aaa;">Powered by Unipro</div>
            </div>
          `
        }
      },
      printBackground: true,
      orientation: 'portrait'
    };

    pdf.create(html, pdfOptions).toStream((err, stream) => {
      if (err) {
        console.error("PDF Generation Error:", err);
        return res.status(500).send(err.message);
      }
      
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="sales_report.pdf"');
      stream.pipe(res);
    });

  } catch (err) {
    console.error("PDF Generation ERROR:", err);
    res.status(500).send(err.message);
  }
});

// Keep old endpoints for compatibility
router.get("/sales-pdf", async (req, res) => {
  res.redirect(`/api/reports/download-pdf?${new URLSearchParams(req.query).toString()}`);
});

router.get("/paymode-html", async (req, res) => {
  res.redirect(`/api/reports/download-pdf?${new URLSearchParams(req.query).toString()}&dayEnd=Paymode`);
});

router.get("/terminal-html", async (req, res) => {
  res.redirect(`/api/reports/download-pdf?${new URLSearchParams(req.query).toString()}&dayEnd=Terminal`);
});

module.exports = router;