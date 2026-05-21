require("dotenv").config();
const express = require("express");
const cors = require("cors");

// Keep process alive for debugging
process.stdin.resume();

process.on("uncaughtException", (err) => {
  console.error("🔥 UNCAUGHT EXCEPTION:", err);
});

process.on("unhandledRejection", (reason, promise) => {
  console.error("🔥 UNHANDLED REJECTION:", reason);
});

const app = express();

// Middlewares
app.use(cors());
app.use(express.json());

// Routes
const permissionRoutes = require("./routes/permissionRoutes");
app.use("/api", permissionRoutes);

const userRoutes = require("./routes/userRoutes");
app.use("/api", userRoutes);

const userGroupRoutes = require("./routes/userGroupRoutes");
app.use("/api/usergroup", userGroupRoutes);

const picklistRoutes = require("./routes/pickListRoutes");
app.use("/api", picklistRoutes);

const posRoutes = require("./routes/posPermissionRoutes");
app.use("/api/pos-permission", posRoutes);

const terminalRoutes = require("./routes/terminalRoutes");
app.use("/api/terminal", terminalRoutes);

const changePasswordRoutes = require("./routes/changePasswordRoutes");
app.use("/api/change-password", changePasswordRoutes);

const priceListRoutes = require("./routes/priceListRoutes");
app.use("/api/pricelist", priceListRoutes);

const salesReportRoutes = require("./routes/salesReportRoutes");
app.use("/api/reports", salesReportRoutes);

const customerRoutes = require("./routes/customerRoutes");
app.use("/api/customer", customerRoutes);

app.get("/", (req, res) => {
  res.send("API Working 🚀");
});

// Server start
const PORT = 5000;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT} 🚀`);
});