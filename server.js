require("dotenv").config({ path: "./config.env" });

const { MongoClient, ObjectId } = require("mongodb");
const express = require("express");
const cors = require("cors");
const path = require("path");

const app = express();
const port = process.env.PORT || 3000;

const uri =
    process.env.MONGODB_PREFIX +
    process.env.MONGODB_USERNAME + ":" +
    encodeURIComponent(process.env.MONGODB_PASSWORD || "") +
    process.env.MONGODB_URL;

if (
    !process.env.MONGODB_PREFIX ||
    !process.env.MONGODB_USERNAME ||
    !process.env.MONGODB_PASSWORD ||
    !process.env.MONGODB_URL
) {
    console.error("Missing MongoDB environment variables. Check config.env.");
    process.exit(1);
}

if (
    !uri.startsWith("mongodb://") &&
    !uri.startsWith("mongodb+srv://")
) {
    console.error("Invalid MongoDB connection string prefix.");
    process.exit(1);
}

const client = new MongoClient(uri);
const db = client.db("ClassHub");

// Middleware
app.use(cors());
app.use(express.json());

app.use(function (request, response, next) {
    console.log(
        "Request Type:", request.method,
        "| Requested URL:", request.url
    );
    next();
});


app.use("/images", express.static(path.join(__dirname, "images")));

// GET - Retrieve all lessons from MongoDB
app.get("/lessons", async function (request, response) {
    try {
        const collection = db.collection("lessons");

        const results = await collection.find({}).toArray();

        response.json(results);

    } catch (error) {
        console.error("Error retrieving lessons:", error);

        response.status(500).json({
            error: "Failed to retrieve lessons"
        });
    }
});

// GET - Retrieve lessons with at least 1 space available
app.get("/altlessons", async function (request, response) {
    try {
        const collection = db.collection("lessons");

        const results = await collection.find({
            availability: { $gte: 1 }
        }).toArray();

        response.json(results);

    } catch (error) {
        console.error("Error retrieving available lessons:", error);

        response.status(500).json({
            error: "Failed to retrieve available lessons"
        });
    }
});

// GET - Search lessons in MongoDB
app.get("/search", async function (request, response) {
    try {
        const searchTerm = (request.query.q || "").trim();

        const collection = db.collection("lessons");

        // Return all lessons if the search field is empty
        if (searchTerm === "") {
            const results = await collection.find({}).toArray();
            return response.json(results);
        }

        const numericSearch = Number(searchTerm);

        const searchConditions = [
            { subject: { $regex: searchTerm, $options: "i" } },
            { location: { $regex: searchTerm, $options: "i" } }
        ];

        // Search numeric fields when the search term is a number
        if (!Number.isNaN(numericSearch)) {
            searchConditions.push(
                { price: numericSearch },
                { availability: numericSearch }
            );
        }

        const results = await collection.find({
            $or: searchConditions
        }).toArray();

        response.json(results);

    } catch (error) {
        console.error("Error searching lessons:", error);

        response.status(500).json({
            error: "Failed to search lessons"
        });
    }
});

// POST - Receive a customer order
app.post("/orders", async function(request, response) {
    const order = request.body;
    
    if (
        !order ||
        typeof order.name !== "string" ||
        typeof order.telephone !== "string" ||
        !Array.isArray(order.cart)
    ) {
        return response.status(400).json({
            error: "Invalid order data"
        });
    }

    try {
        const collection = db.collection("Orders");

        const result = await collection.insertOne(order);

        console.log("Order saved successfully:", result.insertedId);

        response.status(201).json({
            message: "Order received and saved successfully",
            orderId: result.insertedId
        });

    } catch (error) {
        console.error("Error saving order:", error);

        response.status(500).json({
            error: "Failed to save order"
        });
    }
});

// POST - Save an order only if telephone number does not already exist
app.post("/altorders", async function (request, response) {

    const order = request.body;

    if (
        !order ||
        typeof order.name !== "string" ||
        typeof order.telephone !== "string" ||
        !Array.isArray(order.cart)
    ) {
        return response.status(400).json({
            error: "Invalid order data"
        });
    }

    try {
        const collection = db.collection("orders");

        // Check whether telephone number already exists
        const existingOrder = await collection.findOne({
            telephone: order.telephone
        });

        if (existingOrder) {
            return response.status(409).json({
                error: "An order with this telephone number already exists"
            });
        }

        // Insert the order if telephone number is not found
        const result = await collection.insertOne(order);

        console.log("Alternate order saved:", result.insertedId);

        response.status(201).json({
            message: "Order saved successfully",
            orderId: result.insertedId
        });

    } catch (error) {
        console.error("Error saving alternate order:", error);

        response.status(500).json({
            error: "Failed to save order"
        });
    }
});

app.put("/lessons/:_id", async function(request, response) {
    try {
        const tempid = request.params._id;

        console.log("Updating lesson with MongoDB ID:", tempid);

        if (!tempid) {
            return response.status(400).json({
                error: "Lesson ID is missing"
            });
        }

        if (
            typeof request.body.availability !== "number" ||
            request.body.availability < 0
        ) {
            return response.status(400).json({
                error: "Invalid availability value"
            });
        }

        const collection = db.collection("lessons");

        // Support both ObjectId and string-form MongoDB IDs
        let query;

        if (/^[a-fA-F0-9]{24}$/.test(tempid)) {
            query = {
                $or: [
                    { _id: new ObjectId(tempid) },
                    { _id: tempid }
                ]
            };
        } else {
            query = {
                _id: tempid
            };
        }

        const updates = {
            $set: {
                availability: request.body.availability
            }
        };

        const result = await collection.updateOne(query, updates);

        console.log("Lesson update result:", result);

        if (result.matchedCount === 0) {
            return response.status(404).json({
                error: "No lesson found with MongoDB ID: " + tempid
            });
        }

        response.status(200).json({
            message: "Lesson availability updated successfully",
            modifiedCount: result.modifiedCount
        });

    } catch (error) {
        console.error("Error updating lesson:", error);

        response.status(500).json({
            error: "Failed to update lesson"
        });
    }
});


// 404 - Route not found
app.use(function (request, response) {
    response.status(404).json({
        error: "404 - Route not found"
    });
});


// Start server after MongoDB connects
async function startServer() {
    try {
        await client.connect();

        console.log("Successfully connected to MongoDB!");

        app.listen(port, function () {
            console.log("ClassHub server running on port " + port);
        });

    } catch (error) {
        console.error("MongoDB connection failed:", error);

        await client.close().catch(() => {});

        process.exit(1);
    }
}

startServer();