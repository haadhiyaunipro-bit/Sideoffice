const express = require("express");
const router = express.Router();
const { sql, poolPromise } = require("../db");

const encodePassword = (input) => {
  return Buffer.from((input || "").toString()).toString("base64");
};

router.get("/usermaster", async (req, res) => {
  try {
    const pool = await poolPromise;
    const result = await pool.request().query(`
      SELECT 
        u.UserId,
        u.UserCode,
        u.UserName,
        u.UserGroupid AS UserGroupId,
        g.UserGroupName,
        u.CreatedBy,
        u.CreatedOn
      FROM dbo.UserMaster u
      LEFT JOIN UserGroupMaster g ON u.UserGroupid = g.UserGroupId
    `);
    res.json(result.recordset);
  } catch (err) {
    console.error("GET USER ERROR:", err.message);
    res.status(500).json({ error: err.message });
  }
});

router.get("/usermaster/:code", async (req, res) => {
  try {
    const pool = await poolPromise;
    const result = await pool.request()
      .input("code", sql.NVarChar, req.params.code)
      .query(`
        SELECT 
          u.UserId,
          u.UserCode,
          u.UserName,
          u.UserPassword,
          u.UserGroupid AS UserGroupId,
          g.UserGroupName,
          u.FirstName,
          u.LastName,
          u.FullName,
          u.NickName,
          u.IdentificationNo,
          u.CardNumber,
          u.isWaiter,
          u.IsDisabled,
          u.CreatedBy,
          u.CreatedOn
        FROM UserMaster u
        LEFT JOIN UserGroupMaster g ON u.UserGroupid = g.UserGroupId
        WHERE u.UserCode = @code
      `);
    res.json(result.recordset[0]);
  } catch (err) {
    console.error("GET SINGLE USER ERROR:", err.message);
    res.status(500).json({ error: err.message });
  }
});

router.get("/usergroups", async (req, res) => {
  try {
    const pool = await poolPromise;
    const result = await pool.request().query(`
      SELECT UserGroupId, UserGroupName
      FROM UserGroupMaster
      WHERE isActive = 1
    `);
    res.json(result.recordset);
  } catch (err) {
    console.error("GET GROUP ERROR:", err.message);
    res.status(500).json({ error: err.message });
  }
});

router.post("/usermaster", async (req, res) => {
  try {
    const pool = await poolPromise;
    console.log("=== PAYLOAD ===");
    console.log(req.body);

    const {
      UserCode, UserName, UserPassword, UserGroupId,
      FirstName, LastName, FullName, NickName,
      IdentificationNo, CardNumber, isWaiter, IsDisabled, CreatedBy
    } = req.body;

    const finalPassword = encodePassword(UserPassword || "");
    const createdBy = CreatedBy || "SYSTEM";

    if (!UserGroupId || UserGroupId === "") {
      return res.status(400).json({ message: "Please select a valid User Role" });
    }

    if (!UserName) {
      return res.status(400).json({ message: "UserName is required" });
    }

    const generateUserCode = () => {
      const timePart = Date.now().toString().slice(-7);
      const randomPart = Math.floor(Math.random() * 900 + 100);
      return `U_${timePart}${randomPart}`;
    };

    let finalUserCode = UserCode || generateUserCode();

    let existingUser = await pool.request()
      .query(`SELECT UserId FROM UserMaster WHERE UserCode = '${finalUserCode}'`);

    while (existingUser.recordset.length > 0) {
      finalUserCode = generateUserCode();
      existingUser = await pool.request()
        .query(`SELECT UserId FROM UserMaster WHERE UserCode = '${finalUserCode}'`);
    }

    // ✅ REMOVED UserId - SQL Server will auto-generate with DEFAULT
    const insertQuery = `
      INSERT INTO UserMaster (
        UserCode, UserName, UserPassword, UserGroupid,
        FirstName, LastName, FullName, NickName,
        IdentificationNo, CardNumber, isWaiter, IsDisabled,
        CreatedBy, CreatedOn
      ) VALUES (
        '${finalUserCode}', 
        '${UserName}', 
        '${finalPassword}', 
        CAST('${UserGroupId}' AS uniqueidentifier),
        '${FirstName || ''}', 
        '${LastName || ''}', 
        '${FullName || ''}', 
        '${NickName || ''}',
        '${IdentificationNo || ''}', 
        '${CardNumber || ''}', 
        ${isWaiter ? 1 : 0}, 
        ${IsDisabled ? 1 : 0},
        '${createdBy}', 
        GETDATE()
      )
    `;

    console.log("Insert Query:", insertQuery);
    await pool.request().query(insertQuery);

    res.json({ message: "User Created Successfully" });

  } catch (err) {
    console.error("SAVE ERROR FULL:", err);
    res.status(500).json({ error: err.message });
  }
});

router.delete("/usermaster/:code", async (req, res) => {
  try {
    const pool = await poolPromise;
    await pool.request()
      .query(`DELETE FROM UserMaster WHERE UserCode = '${req.params.code}'`);
    res.json({ message: "User Deleted Successfully" });
  } catch (err) {
    console.error("DELETE ERROR:", err.message);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;