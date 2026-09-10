#include <ktx.h>
#include "vk2gl.h"
#include "ktxint.h"
#define BCDEC_IMPLEMENTATION
#define BCDEC_BC4BC5_PRECISE
#include "vendor/bcdec.h"
#include <emscripten/bind.h>
#include <algorithm>
#include <memory>
#include <stdexcept>
#include <vector>

using emscripten::val;
namespace {
void check(KTX_error_code code) {
    if (code != KTX_SUCCESS) throw std::runtime_error(ktxErrorString(code));
}
struct Destroy { void operator()(ktxTexture* t) const { if (t) ktxTexture_Destroy(t); } };
class Document {
    std::unique_ptr<ktxTexture, Destroy> texture;
    std::vector<float> decoded;
    std::vector<uint8_t> etcPixels;
public:
    explicit Document(val input) {
        auto bytes = emscripten::convertJSArrayToNumberVector<uint8_t>(input);
        ktxTexture* t = nullptr;
        auto result = ktxTexture_CreateFromMemory(bytes.data(), bytes.size(),
                KTX_TEXTURE_CREATE_LOAD_IMAGE_DATA_BIT, &t);
        texture.reset(t);
        check(result);
    }
    val info() const {
        auto* t = texture.get();
        val out = val::object();
        out.set("version", t->classId == ktxTexture2_c ? 2 : 1);
        out.set("width", t->baseWidth); out.set("height", t->baseHeight);
        out.set("depth", t->baseDepth); out.set("dimensions", t->numDimensions);
        out.set("levels", t->numLevels); out.set("layers", t->numLayers);
        out.set("faces", t->numFaces); out.set("isArray", bool(t->isArray));
        out.set("compressed", bool(t->isCompressed));
        out.set("dataSize", double(t->dataSize));
        out.set("orientation", std::string{char(t->orientation.x), char(t->orientation.y), char(t->orientation.z)});
        out.set("swizzle", key("KTXswizzle"));
        if (t->classId == ktxTexture2_c) {
            auto* t2 = reinterpret_cast<ktxTexture2*>(t);
            out.set("vkFormat", t2->vkFormat);
            out.set("needsTranscoding", bool(ktxTexture2_NeedsTranscoding(t2)));
            out.set("transfer", uint32_t(ktxTexture2_GetOETF_e(t2)));
            out.set("primaries", uint32_t(ktxTexture2_GetPrimaries_e(t2)));
            out.set("premultiplied", bool(ktxTexture2_GetPremultipliedAlpha(t2)));
        } else {
            auto* t1 = reinterpret_cast<ktxTexture1*>(t);
            out.set("glInternalFormat", t1->glInternalformat);
            out.set("needsTranscoding", false);
            out.set("transfer", (t1->glInternalformat == GL_SRGB8 || t1->glInternalformat == GL_SRGB8_ALPHA8 || (t1->glInternalformat >= 0x8C4C && t1->glInternalformat <= 0x8C4F) || t1->glInternalformat == 0x8E8D || t1->glInternalformat == 0x9275 || t1->glInternalformat == 0x9277 || t1->glInternalformat == 0x9279 || (t1->glInternalformat >= 0x93D0 && t1->glInternalformat <= 0x93DD)) ? 2 : 1);
            out.set("primaries", 1); out.set("premultiplied", false);
        }
        return out;
    }
    std::string key(std::string name) const {
        unsigned size = 0; void* value = nullptr;
        if (ktxHashList_FindValue(&texture->kvDataHead, name.c_str(), &size, &value) != KTX_SUCCESS) return "";
        auto* chars = static_cast<char*>(value);
        while (size && chars[size-1] == '\0') --size;
        return std::string(chars, size);
    }
    void transcode() {
        if (texture->classId == ktxTexture2_c)
            check(ktxTexture2_TranscodeBasis(reinterpret_cast<ktxTexture2*>(texture.get()), KTX_TTF_RGBA32, 0));
    }
    void decodeAstc() {
        if (texture->classId != ktxTexture2_c) throw std::runtime_error("ASTC software decoding requires KTX2");
        check(ktxTexture2_DecodeAstc(reinterpret_cast<ktxTexture2*>(texture.get())));
    }
    void decodeBlocks(val out, const uint8_t* bytes, size_t size) {
        auto format = out["internalFormat"].as<unsigned>();
        auto width = out["width"].as<unsigned>(), height = out["height"].as<unsigned>();
        int kind = 0;
        bool signedData = false;
        switch (format) {
            case 0x83F0: case 0x83F1: case 0x8C4C: case 0x8C4D: kind = 1; break;
            case 0x83F2: case 0x8C4E: kind = 2; break;
            case 0x83F3: case 0x8C4F: kind = 3; break;
            case 0x8DBB: case 0x8DBC: kind = 4; signedData = format == 0x8DBC; break;
            case 0x8DBD: case 0x8DBE: kind = 5; signedData = format == 0x8DBE; break;
            case 0x8E8E: case 0x8E8F: kind = 6; signedData = format == 0x8E8E; break;
            case 0x8E8C: case 0x8E8D: kind = 7; break;
        }
        if (!kind) {
            if (format != 0x8D64 && (format < 0x9270 || format > 0x9279)) return;
            unsigned blockSize = (format == 0x9272 || format == 0x9273 || format == 0x9278 || format == 0x9279) ? 16 : 8;
            if (size < size_t((width+3)/4) * ((height+3)/4) * blockSize) throw std::runtime_error("Truncated ETC blocks");
            GLubyte* pixels = nullptr;
            GLenum pixelFormat, internalFormat, type;
            check(_ktxUnpackETC(bytes, format, width, height, &pixels, &pixelFormat, &internalFormat, &type, _KTX_ALL_R16_FORMATS, GL_TRUE));
            std::unique_ptr<GLubyte, decltype(&free)> owner(pixels, free);
            unsigned channels = pixelFormat == GL_RED ? 1 : pixelFormat == GL_RG ? 2 : pixelFormat == GL_RGB ? 3 : 4;
            size_t length = size_t(width) * height * channels * (type == GL_UNSIGNED_BYTE ? 1 : 2);
            etcPixels.assign(pixels, pixels + length);
            out.set("compressed", false); out.set("alignment", 1);
            out.set("internalFormat", internalFormat); out.set("format", pixelFormat); out.set("type", type);
            out.set("bytes", val(emscripten::typed_memory_view(etcPixels.size(), etcPixels.data())));
            return;
        }
        unsigned blockSize = kind == 1 || kind == 4 ? 8 : 16;
        unsigned blocksWide = (width + 3) / 4, blocksHigh = (height + 3) / 4;
        if (size < size_t(blocksWide) * blocksHigh * blockSize) throw std::runtime_error("Truncated BC blocks");
        decoded.assign(size_t(width) * height * 4, 0.0f);
        for (unsigned by = 0; by < blocksHigh; ++by) for (unsigned bx = 0; bx < blocksWide; ++bx) {
            const void* block = bytes + (by * blocksWide + bx) * blockSize;
            uint8_t rgba[64] = {};
            float values[48] = {};
            switch (kind) {
                case 1: bcdec_bc1(block, rgba, 16); break;
                case 2: bcdec_bc2(block, rgba, 16); break;
                case 3: bcdec_bc3(block, rgba, 16); break;
                case 4: bcdec_bc4_float(block, values, 4, signedData); break;
                case 5: bcdec_bc5_float(block, values, 8, signedData); break;
                case 6: bcdec_bc6h_float(block, values, 12, signedData); break;
                case 7: bcdec_bc7(block, rgba, 16); break;
            }
            for (unsigned y = 0; y < 4 && by*4+y < height; ++y) for (unsigned x = 0; x < 4 && bx*4+x < width; ++x) {
                auto dest = (size_t(by*4+y) * width + bx*4+x) * 4;
                auto source = y*4+x;
                decoded[dest+3] = 1;
                if (kind >= 4 && kind <= 6) {
                    unsigned channels = kind - 3;
                    for (unsigned c = 0; c < channels; ++c) decoded[dest+c] = values[source*channels+c];
                } else {
                    for (unsigned c = 0; c < 4; ++c) decoded[dest+c] = rgba[source*4+c] / 255.0f;
                    if (format == 0x83F0 || format == 0x8C4C) decoded[dest+3] = 1;
                }
            }
        }
        out.set("compressed", false); out.set("alignment", 1);
        out.set("internalFormat", unsigned(GL_RGBA32F)); out.set("format", unsigned(GL_RGBA)); out.set("type", unsigned(GL_FLOAT));
        out.set("bytes", val(emscripten::typed_memory_view(decoded.size()*sizeof(float), reinterpret_cast<uint8_t*>(decoded.data()))));
    }
    val image(uint32_t level, uint32_t layer, uint32_t face, uint32_t slice) {
        auto* t = texture.get();
        if (level >= t->numLevels || layer >= t->numLayers || face >= t->numFaces ||
            slice >= std::max(1u, t->baseDepth >> level)) throw std::runtime_error("Invalid subresource");
        ktx_size_t offset = 0;
        check(ktxTexture_GetImageOffset(t, level, layer, t->isCubemap ? face : slice, &offset));
        auto size = ktxTexture_GetImageSize(t, level);
        if (offset > t->dataSize || size > t->dataSize - offset) throw std::runtime_error("Invalid image bounds");
        val out = val::object();
        out.set("width", std::max(1u, t->baseWidth >> level));
        out.set("height", std::max(1u, t->baseHeight >> level));
        out.set("compressed", bool(t->isCompressed));
        out.set("alignment", t->classId == ktxTexture1_c ? 4 : 1);
        if (t->classId == ktxTexture2_c) {
            auto fmt = VkFormat(reinterpret_cast<ktxTexture2*>(t)->vkFormat);
            out.set("internalFormat", vkFormat2glInternalFormat(fmt));
            out.set("format", vkFormat2glFormat(fmt)); out.set("type", vkFormat2glType(fmt));
        } else {
            auto* t1 = reinterpret_cast<ktxTexture1*>(t);
            out.set("internalFormat", t1->glInternalformat);
            out.set("format", t1->glFormat); out.set("type", t1->glType);
        }
        out.set("bytes", val(emscripten::typed_memory_view(size, t->pData + offset)));
        if (t->isCompressed) decodeBlocks(out, t->pData + offset, size);
        return out;
    }
};
}
EMSCRIPTEN_BINDINGS(ktx_viewer) {
    emscripten::class_<Document>("Document").constructor<val>()
        .function("info", &Document::info).function("key", &Document::key)
        .function("transcode", &Document::transcode).function("decodeAstc", &Document::decodeAstc)
        .function("image", &Document::image);
}
