const express = require("express");
const router = express.Router();
const { poolPromise, sql } = require("../db");
const { v4: uuidv4 } = require("uuid");


// ================= GET CUSTOMER =================
router.get("/", async (req, res) => {
  try {
    const pool = await poolPromise;

    const result = await pool.request().query(`
      SELECT TOP 10 *
      FROM vw_customermaster
      ORDER BY CreatedOn DESC
    `);

    res.json(result.recordset);

  } catch (err) {
    console.error("GET ERROR:", err);
    res.status(500).json({ message: err.message });
  }
});


// ================= SAVE CUSTOMER =================
router.post("/", async (req, res) => {
  try {
    const pool = await poolPromise;

    console.log("BODY:", req.body);

    const {
      Name,
      ContactPerson,
      EmailId1,
      Address1_Line1,
      Address1_City,
      Address1_PostalCode,
      Address1_Telephone1,
      DOB,

      // 🔥 ADD NEW FIELDS
      GovermentId,
      MealRates,
      MemberMealAllowed,
      Nosales,
      InvoiceDate
    } = req.body;

    // ✅ VALIDATION
    if (!Name || !ContactPerson) {
      return res.status(400).json({
        success: false,
        message: "Name & ContactPerson required"
      });
    }

    // 🔥 AUTO VALUES
    const customerId = uuidv4();
    const customerCode = "C-" + Date.now();
    const addressId = uuidv4();
    const routeId = uuidv4();

    await pool.request()

      // ================= PRIMARY =================
      .input("CustomerId", sql.UniqueIdentifier, customerId)
      .input("CustomerCode", sql.VarChar(20), customerCode)

      // ================= BASIC =================
      .input("Name", sql.VarChar(160), Name)
      .input("ContactPerson", sql.VarChar(100), ContactPerson)
      .input("EmailId1", sql.VarChar(100), EmailId1 || "")
      .input("DOB", sql.DateTime, DOB || null)
      .input("GovermentId", sql.VarChar(50), GovermentId || "NA")

      // ================= CUSTOM =================
      .input("MealRates", sql.Int, MealRates || 0)
      .input("MemberMealAllowed", sql.Int, MemberMealAllowed || 0)
      .input("Nosales", sql.Int, Nosales || 0)
      .input("InvoiceDate", sql.DateTime, InvoiceDate || null)

      // ================= ADDRESS =================
      .input("Address1_Id", sql.UniqueIdentifier, addressId)
      .input("Address1_Name", sql.VarChar(200), "Home")
      .input("Address1_TypeCode", sql.Int, 1)
      .input("Address1_PrimaryContactName", sql.VarChar(150), ContactPerson)
      .input("Address1_Line1", sql.VarChar(50), Address1_Line1 || "")
      .input("Address1_City", sql.VarChar(50), Address1_City || "Singapore")
      .input("Address1_PostalCode", sql.VarChar(20), Address1_PostalCode || "")
      .input("Address1_Telephone1", sql.VarChar(20), Address1_Telephone1 || "")

      // ================= SYSTEM =================
      .input("CategoryCode", sql.Int, 2)
      .input("ClassificationCode", sql.Int, 2)
      .input("StatusCode", sql.Int, 1)
      .input("GstType", sql.Char(1), "Z")

      // 🔥 SAFE DEFAULTS (prevents DB crash)
      .input("IsActive", sql.Bit, 1)
      .input("CustomerTypeCode", sql.Int, 1)
      .input("CurrencyCode", sql.VarChar(10), "SGD")

      .input("OwnerBusinessUnitId", sql.UniqueIdentifier, "00000000-0000-0000-0000-000000000000")
      .input("RouteId", sql.UniqueIdentifier, routeId)

      .input("CreatedBy", sql.UniqueIdentifier, "00000000-0000-0000-0000-000000000000")
      .input("CreatedOn", sql.DateTime, new Date())

      // ================= INSERT =================
      .query(`
        INSERT INTO CustomerMaster (
          CustomerId, CustomerCode,
          Name, ContactPerson, EmailId1, DOB,

          Address1_Id,
          Address1_Name,
          Address1_TypeCode,
          Address1_PrimaryContactName,
          Address1_Line1,
          Address1_City,
          Address1_PostalCode,
          Address1_Telephone1,

          -- 🔥 MANDATORY & CUSTOM
          GovermentId,
          MealRates,
          MemberMealAllowed,
          Nosales,
          InvoiceDate,

          CategoryCode,
          ClassificationCode,
          StatusCode,
          GstType,

          OwnerBusinessUnitId,
          RouteId,

          CreatedBy,
          CreatedOn,

          -- 🔥 SAFE FIELDS
          IsActive,
          CustomerTypeCode,
          CurrencyCode
        )
        VALUES (
          @CustomerId, @CustomerCode,
          @Name, @ContactPerson, @EmailId1, @DOB,

          @Address1_Id,
          @Address1_Name,
          @Address1_TypeCode,
          @Address1_PrimaryContactName,
          @Address1_Line1,
          @Address1_City,
          @Address1_PostalCode,
          @Address1_Telephone1,

          -- 🔥 MANDATORY & CUSTOM
          @GovermentId,
          @MealRates,
          @MemberMealAllowed,
          @Nosales,
          @InvoiceDate,

          @CategoryCode,
          @ClassificationCode,
          @StatusCode,
          @GstType,

          @OwnerBusinessUnitId,
          @RouteId,

          @CreatedBy,
          @CreatedOn,

          @IsActive,
          @CustomerTypeCode,
          @CurrencyCode
        )
      `);

    // ✅ RESPONSE
    res.json({
      success: true,
      message: "Saved successfully",
      CustomerCode: customerCode
    });

  } catch (err) {
    console.error("🔥 INSERT ERROR:", err);

    res.status(500).json({
      success: false,
      message: err.message
    });
  }
});

module.exports = router;