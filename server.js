const express = require("express");
const cors = require("cors");
const { MongoClient } = require("mongodb");

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static("public"));

const MONGO_URI = process.env.MONGO_URI || "mongodb://127.0.0.1:27017";

const DB_NAME = "flight_analytics";

let db;

// Connect once when server starts
async function connectDB() {
  const client = new MongoClient(MONGO_URI);
  await client.connect();
  db = client.db(DB_NAME);
  console.log("✅ Connected to MongoDB:", MONGO_URI, "DB:", DB_NAME);
}

// ----------- API 1: Busiest airports (departures + arrivals) -----------
app.get("/api/busiest-airports", async (req, res) => {
  try {
    const limit = Number(req.query.limit || 10);

    const pipeline = [
      {
        $facet: {
          dep: [{ $group: { _id: "$OriginAirportID", departures: { $sum: 1 } } }],
          arr: [{ $group: { _id: "$DestAirportID", arrivals: { $sum: 1 } } }]
        }
      },
      { $project: { combined: { $concatArrays: ["$dep", "$arr"] } } },
      { $unwind: "$combined" },
      {
        $group: {
          _id: "$combined._id",
          departures: { $sum: { $ifNull: ["$combined.departures", 0] } },
          arrivals: { $sum: { $ifNull: ["$combined.arrivals", 0] } }
        }
      },
      { $addFields: { totalTraffic: { $add: ["$departures", "$arrivals"] } } },
      {
        $lookup: {
          from: "airports",
          localField: "_id",
          foreignField: "airport_id",
          as: "airport"
        }
      },
      { $unwind: "$airport" },
      {
        $project: {
          _id: 0,
          airport_id: "$_id",
          name: "$airport.name",
          city: "$airport.city",
          state: "$airport.state",
          departures: 1,
          arrivals: 1,
          totalTraffic: 1
        }
      },
      { $sort: { totalTraffic: -1 } },
      { $limit: limit }
    ];

    const data = await db.collection("flights").aggregate(pipeline).toArray();
    res.json(data);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to compute busiest airports" });
  }
});

// ----------- API 2: Average delay by carrier -----------
app.get("/api/delay-by-carrier", async (req, res) => {
  try {
    const pipeline = [
      { $match: { Carrier: { $ne: null }, DepDelay: { $ne: null }, ArrDelay: { $ne: null } } },
      {
        $group: {
          _id: "$Carrier",
          flights: { $sum: 1 },
          avgDepDelay: { $avg: "$DepDelay" },
          avgArrDelay: { $avg: "$ArrDelay" }
        }
      },
      {
        $project: {
          _id: 0,
          carrier: "$_id",
          flights: 1,
          avgDepDelay: { $round: ["$avgDepDelay", 2] },
          avgArrDelay: { $round: ["$avgArrDelay", 2] }
        }
      },
      { $sort: { avgArrDelay: -1 } }
    ];

    const data = await db.collection("flights").aggregate(pipeline).toArray();
    res.json(data);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to compute delays by carrier" });
  }
});

// ----------- API 3: Top routes + delays -----------
app.get("/api/top-routes", async (req, res) => {
  try {
    const limit = Number(req.query.limit || 10);

    const pipeline = [
      {
        $group: {
          _id: { origin: "$OriginAirportID", dest: "$DestAirportID" },
          flights: { $sum: 1 },
          avgDepDelay: { $avg: "$DepDelay" },
          avgArrDelay: { $avg: "$ArrDelay" }
        }
      },
      { $sort: { flights: -1 } },
      { $limit: limit },

      {
        $lookup: {
          from: "airports",
          localField: "_id.origin",
          foreignField: "airport_id",
          as: "originAirport"
        }
      },
      { $unwind: "$originAirport" },

      {
        $lookup: {
          from: "airports",
          localField: "_id.dest",
          foreignField: "airport_id",
          as: "destAirport"
        }
      },
      { $unwind: "$destAirport" },

      {
        $project: {
          _id: 0,
          origin_id: "$_id.origin",
          origin_name: "$originAirport.name",
          origin_city: "$originAirport.city",
          origin_state: "$originAirport.state",
          dest_id: "$_id.dest",
          dest_name: "$destAirport.name",
          dest_city: "$destAirport.city",
          dest_state: "$destAirport.state",
          flights: 1,
          avgDepDelay: { $round: ["$avgDepDelay", 2] },
          avgArrDelay: { $round: ["$avgArrDelay", 2] }
        }
      }
    ];

    const data = await db.collection("flights").aggregate(pipeline).toArray();
    res.json(data);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to compute top routes" });
  }
});

// Start server after DB connection
const PORT = process.env.PORT || 3000;
connectDB()
  .then(() => {
    app.listen(PORT, () => console.log(`✅ Server running at http://localhost:${PORT}`));
  })
  .catch((err) => {
    console.error("❌ MongoDB connection failed:", err);
    process.exit(1);
  });