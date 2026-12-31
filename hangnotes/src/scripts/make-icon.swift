import AppKit

// Run from the repository root. An explicit output path creates only the ICNS.
let args = CommandLine.arguments
let root = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
let resources = root.appendingPathComponent("Resources")
let target = args.count > 1 ? URL(fileURLWithPath: args[1]) : resources.appendingPathComponent("AppIcon.icns")

func artwork(_ name: String) throws -> NSImage {
    let data = try Data(contentsOf: resources.appendingPathComponent(name))
    guard let image = NSImage(data: data) else { throw CocoaError(.fileReadCorruptFile) }
    image.cacheMode = .never
    return image
}

func png(_ art: NSImage, size: Int) throws -> Data {
    guard let rep = NSBitmapImageRep(bitmapDataPlanes:nil, pixelsWide:size, pixelsHigh:size,
                                     bitsPerSample:8, samplesPerPixel:4, hasAlpha:true, isPlanar:false,
                                     colorSpaceName:.deviceRGB, bytesPerRow:0, bitsPerPixel:0),
          let ctx = NSGraphicsContext(bitmapImageRep:rep) else { throw CocoaError(.fileWriteUnknown) }
    NSGraphicsContext.saveGraphicsState()
    defer { NSGraphicsContext.restoreGraphicsState() }
    NSGraphicsContext.current = ctx
    ctx.imageInterpolation = .high
    art.draw(in: CGRect(x:0, y:0, width:size, height:size), from:.zero, operation:.copy, fraction:1)
    guard let data = rep.representation(using:.png, properties:[:]) else { throw CocoaError(.fileWriteUnknown) }
    return data
}

let standard = try artwork("AppIcon.svg")
let compact = try artwork("AppIcon-compact.svg")
let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
let iconset = directory.appendingPathComponent("AppIcon.iconset")
let compiled = directory.appendingPathComponent("AppIcon.icns")
try FileManager.default.createDirectory(at:iconset, withIntermediateDirectories:true)
defer { try? FileManager.default.removeItem(at:directory) }
for points in [16, 32, 128, 256, 512] {
    for scale in [1, 2] {
        let pixels = points * scale
        let suffix = scale == 2 ? "@2x" : ""
        let name = "icon_\(points)x\(points)\(suffix).png"
        let data = try png(pixels <= 32 ? compact : standard, size:pixels)
        try data.write(to:iconset.appendingPathComponent(name))
    }
}

// iconutil also encodes the legacy alpha masks used by small Finder icons.
let tool = Process()
tool.executableURL = URL(fileURLWithPath:"/usr/bin/iconutil")
tool.arguments = ["--convert", "icns", "--output", compiled.path, iconset.path]
try tool.run()
tool.waitUntilExit()
guard tool.terminationStatus == 0 else { throw CocoaError(.fileWriteUnknown) }
try Data(contentsOf:compiled).write(to:target, options:.atomic)
if args.count == 1 {
    let master = try Data(contentsOf:iconset.appendingPathComponent("icon_512x512@2x.png"))
    try master.write(to:resources.appendingPathComponent("AppIcon-source.png"),options:.atomic)
    try master.write(to:root.appendingPathComponent("windows/assets/icon.png"),options:.atomic)
}
