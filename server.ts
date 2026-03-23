import express from "express";
import { createServer } from "http";
import { Server } from "socket.io";
import { createServer as createViteServer } from "vite";
import path from "path";
import fs from "fs";

const PORT = 3000;
const DATA_FILE = path.join(process.cwd(), "survey_data.json");

// Initialize data file if not exists
if (!fs.existsSync(DATA_FILE)) {
  fs.writeFileSync(DATA_FILE, JSON.stringify([]));
}

async function startServer() {
  const app = express();
  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    cors: {
      origin: "*",
    },
  });

  app.use(express.json());

  // API Routes
  app.get("/api/surveys", (req, res) => {
    const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
    res.json(data);
  });

  app.post("/api/surveys", (req, res) => {
    const newSurvey = {
      id: Date.now(),
      timestamp: new Date().toISOString(),
      ...req.body,
    };
    
    const data = JSON.parse(fs.readFileSync(DATA_FILE, "utf-8"));
    data.push(newSurvey);
    fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
    
    // Notify all clients via socket
    io.emit("survey_updated", data);
    
    res.status(201).json(newSurvey);
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
