const { ObjectId } = require("mongodb");

// Os documentos legados podem guardar a mesma referência como texto ou ObjectId.
function referencias(id) {
    return { $in: [String(id), new ObjectId(id)] };
}

module.exports = { referencias };
