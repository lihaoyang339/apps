#pragma once
#import <AppKit/AppKit.h>
#import <QuartzCore/QuartzCore.h>
#import <Metal/Metal.h>
#include "World.hpp"
#include <memory>
using namespace bytepet;
#include <array>
#include <mutex>
#include <memory>
#include <numeric>

static constexpr const char *pixelShader=R"MSL(
#include <metal_stdlib>
using namespace metal;
struct Raster {float4 position [[position]]; float2 uv;};
vertex Raster plane(uint v [[vertex_id]]) {
    float2 st=float2((v<<1)&2,v&2);
    return {float4(st*float2(2,-2)+float2(-1,1),0,1),st};
}
fragment float4 pixel(Raster pt [[stage_in]],texture2d<float> frame [[texture(0)]]) {
    constexpr sampler s(address::clamp_to_zero,filter::nearest);
    float4 c=frame.sample(s,pt.uv);
    return float4(c.rgb*c.a,c.a);
}
)MSL";
struct Telemetry {
    std::mutex lock;
    std::vector<double> samples;
    void append(double t){
        if(t<=0)return;
        std::lock_guard<std::mutex> l(lock); samples.push_back(t);
    }
    void report(){
        std::lock_guard<std::mutex> l(lock);
        std::sort(samples.begin(),samples.end());
        if(samples.size()<3){printf("insufficient presentation data\n");return;}
        std::vector<double> gaps;
        for(size_t i=1;i<samples.size();i++)gaps.push_back((samples[i]-samples[i-1])*1000);
        for(size_t i=0;i<gaps.size();i++)if(gaps[i]>25)printf("gap %.2fms at %.2fs\n",gaps[i],samples[i]-samples.front());
        std::sort(gaps.begin(),gaps.end());
        printf("presented=%zu duration=%.3f fps=%.3f p50=%.2fms p95=%.2fms worst=%.2fms gaps_over_25ms=%zu\n",samples.size(),samples.back()-samples.front(),(samples.size()-1)/(samples.back()-samples.front()),gaps[gaps.size()/2],gaps[gaps.size()*95/100],gaps.back(),size_t(std::count_if(gaps.begin(),gaps.end(),[](double x){return x>25;})));
        fflush(stdout);
    }
};
struct SpriteRows {
    int first=0,count=H;
    bool operator==(const SpriteRows&) const=default;
};
@interface PixelView:NSView {
@public
    id<MTLDevice> gpu;
    id<MTLCommandQueue> queue;
    id<MTLRenderPipelineState> pipeline;
    CAMetalLayer *surface;
    std::array<id<MTLTexture>,3> pool;
    dispatch_semaphore_t available;
    Grid cache;
    SpriteRows visibleRows;
    int slot;
    bool dirty;
    std::shared_ptr<Telemetry> stats;
}
@property(copy) void (^pointer)(NSEvent*);
-(BOOL)prepare;
-(BOOL)render:(const Grid&)frame rows:(SpriteRows)rows;
-(bool)inside:(NSPoint)p;
@end
@implementation PixelView
-(BOOL)isOpaque {return NO;}
-(BOOL)acceptsFirstMouse:(NSEvent*)evt{return YES;}
-(void)mouseDown:(NSEvent*)e {if(_pointer)_pointer(e);}
-(void)mouseDragged:(NSEvent*)e {if(_pointer)_pointer(e);}
-(void)mouseUp:(NSEvent*)e {if(_pointer)_pointer(e);}
-(void)rightMouseDown:(NSEvent*)e {if(_pointer)_pointer(e);}
-(CALayer*)makeBackingLayer{return [CAMetalLayer layer];}
-(void)viewDidChangeBackingProperties {
    [super viewDidChangeBackingProperties]; dirty=true;
}
-(BOOL)prepare {
    self.wantsLayer=YES;surface=(CAMetalLayer*)self.layer;
    gpu=MTLCreateSystemDefaultDevice();if(!gpu)return NO;
    surface.device=gpu;surface.opaque=NO;surface.pixelFormat=MTLPixelFormatBGRA8Unorm;
    surface.framebufferOnly=YES;surface.maximumDrawableCount=3;
    surface.backgroundColor=NSColor.clearColor.CGColor;
    queue=[gpu newCommandQueue];
    NSError *error=nil;id<MTLLibrary> lib=[gpu newLibraryWithSource:[NSString stringWithUTF8String:pixelShader] options:nil error:&error];
    if(!lib){NSLog(@"%@",error);return NO;}
    auto d=[MTLRenderPipelineDescriptor new];d.vertexFunction=[lib newFunctionWithName:@"plane"];
    d.fragmentFunction=[lib newFunctionWithName:@"pixel"];d.colorAttachments[0].pixelFormat=surface.pixelFormat;
    pipeline=[gpu newRenderPipelineStateWithDescriptor:d error:&error];
    if(!pipeline){NSLog(@"%@",error);return NO;}
    available=dispatch_semaphore_create(3);return YES;
}
-(bool)inside:(NSPoint)p {
    if(!NSPointInRect(p,self.bounds))return false;
    int x=int(W*p.x/self.bounds.size.width);
    int y=visibleRows.first+visibleRows.count-1-int(visibleRows.count*p.y/self.bounds.size.height);
    return cache.px[y*W+x]>>24>180;
}
-(BOOL)render:(const Grid&)frame rows:(SpriteRows)rows {
    CGSize size=[self convertRectToBacking:self.bounds].size;
    if(size.width<1||size.height<1)return NO;
    if(!CGSizeEqualToSize(surface.drawableSize,size)){surface.drawableSize=size;dirty=true;}
    if(!stats&&!dirty&&visibleRows==rows&&cache.px==frame.px)return YES;
    if(dispatch_semaphore_wait(available,DISPATCH_TIME_NOW))return NO;
    id<CAMetalDrawable> drawable=[surface nextDrawable];
    if(!drawable){dirty=true;dispatch_semaphore_signal(available);return NO;}
    NSUInteger w=W,h=rows.count;
    slot=(slot+1)%3;
    auto &t=pool[slot];
    if(!t||t.width!=w||t.height!=h){
        auto desc=[MTLTextureDescriptor texture2DDescriptorWithPixelFormat:MTLPixelFormatBGRA8Unorm width:w height:h mipmapped:NO];
        desc.storageMode=MTLStorageModeShared;desc.usage=MTLTextureUsageShaderRead;
        t=[gpu newTextureWithDescriptor:desc];
    }
    [t replaceRegion:MTLRegionMake2D(0,0,w,h) mipmapLevel:0 withBytes:frame.px.data()+rows.first*W bytesPerRow:w*4];
    auto pass=[MTLRenderPassDescriptor renderPassDescriptor];
    pass.colorAttachments[0].texture=drawable.texture;pass.colorAttachments[0].loadAction=MTLLoadActionDontCare;
    pass.colorAttachments[0].storeAction=MTLStoreActionStore;
    auto cb=[queue commandBuffer];auto enc=[cb renderCommandEncoderWithDescriptor:pass];
    [enc setRenderPipelineState:pipeline];[enc setFragmentTexture:t atIndex:0];
    [enc drawPrimitives:MTLPrimitiveTypeTriangle vertexStart:0 vertexCount:3];[enc endEncoding];
    dispatch_semaphore_t sem=available;
    [cb addCompletedHandler:^(id<MTLCommandBuffer>){dispatch_semaphore_signal(sem);}];
    if(stats){
        auto log=stats;
        [drawable addPresentedHandler:^(id<MTLDrawable> obj){log->append(obj.presentedTime);}];
    }
    [cb presentDrawable:drawable];[cb commit];
    cache=frame;visibleRows=rows;dirty=false;
    return YES;
}
@end
