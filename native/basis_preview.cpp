#include "basisu_transcoder.h"
#define BCDEC_STATIC
#define BCDEC_IMPLEMENTATION
#include "vendor/bcdec.h"
#include <emscripten/bind.h>
#include <algorithm>
#include <stdexcept>
#include <vector>

using emscripten::val;
using Format = basist::transcoder_texture_format;

class BasisDocument {
    std::vector<uint8_t> input;
    basist::ktx2_transcoder codec;
    std::vector<uint8_t> rgba, blocks;

    std::string key(const char* name, const char* fallback) const {
        auto value = codec.find_key(name);
        if (!value || !value->size() || value->size() > 8) return fallback;
        auto start = reinterpret_cast<const char*>(value->data());
        return std::string(start, std::find(start, start + value->size(), '\0'));
    }

public:
    explicit BasisDocument(val bytes) : input(emscripten::convertJSArrayToNumberVector<uint8_t>(bytes)) {
        basist::basisu_transcoder_init();
        if (!codec.init(input.data(), input.size()) || !(codec.is_xubc7() || codec.is_xuastc_ldr()) ||
            !codec.start_transcoding()) throw std::runtime_error("Invalid XUBC7 or XUASTC LDR texture.");
    }

    val info() const {
        val out = val::object();
        out.set("codec", std::string(codec.is_xubc7() ? "XUBC7" : "XUASTC LDR"));
        out.set("blockWidth", codec.get_block_width());
        out.set("blockHeight", codec.get_block_height());
        out.set("orientation", key("KTXorientation", "rd"));
        out.set("swizzle", key("KTXswizzle", "rgba"));
        out.set("transfer", codec.get_dfd_transfer_func());
        out.set("primaries", unsigned(codec.get_dfd_color_primaries()));
        out.set("premultiplied", bool(codec.get_dfd_flags() & 1));
        return out;
    }

    val image(unsigned mip, unsigned layer, unsigned face, unsigned slice) {
        if (mip >= codec.get_levels() || layer >= std::max(1u, codec.get_layers()) ||
            face >= codec.get_faces() || slice) throw std::runtime_error("Invalid subresource.");
        unsigned width = std::max(1u, codec.get_width() >> mip);
        unsigned height = std::max(1u, codec.get_height() >> mip);
        rgba.resize(size_t(width) * height * 4);
        if (codec.is_xubc7()) {
            unsigned columns = (width + 3) / 4, rows = (height + 3) / 4;
            blocks.resize(size_t(columns) * rows * 16);
            if (!codec.transcode_image_level(mip, layer, face, blocks.data(), columns * rows, Format::cTFBC7_RGBA))
                throw std::runtime_error("Could not reconstruct BC7 blocks.");
            for (unsigned y = 0; y < height; y += 4) for (unsigned x = 0; x < width; x += 4) {
                uint8_t tile[64];
                bcdec_bc7(blocks.data() + ((y / 4) * columns + x / 4) * 16, tile, 16);
                for (unsigned row = 0; row < std::min(4u, height - y); ++row)
                    std::copy_n(tile + row * 16, std::min(4u, width - x) * 4, rgba.data() + ((y + row) * width + x) * 4);
            }
        } else if (!codec.transcode_image_level(mip, layer, face, rgba.data(), width * height,
                                                 Format::cTFRGBA32, 0, width, height)) {
            throw std::runtime_error("Could not decode XUASTC LDR image.");
        }
        val out = val::object();
        out.set("width", width); out.set("height", height); out.set("compressed", false);
        out.set("type", 0x1401); out.set("format", 0x1908); out.set("alignment", 1);
        out.set("bytes", val(emscripten::typed_memory_view(rgba.size(), rgba.data())));
        return out;
    }

    val bc7Blocks() const {
        return val(emscripten::typed_memory_view(blocks.size(), blocks.data()));
    }
};

EMSCRIPTEN_BINDINGS(basis_preview) {
    emscripten::class_<BasisDocument>("Document").constructor<val>()
        .function("info", &BasisDocument::info).function("image", &BasisDocument::image)
        .function("bc7Blocks", &BasisDocument::bc7Blocks);
}
