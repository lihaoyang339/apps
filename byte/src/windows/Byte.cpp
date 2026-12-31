#include "../Source/World.hpp"
#include <windows.h>
#include <shellapi.h>
#include <dwmapi.h>
#include <chrono>
#include <cwchar>

namespace bp = bytepet;
namespace {
bp::World world;
bp::Kitty cat;
bp::Trinket toy;
RECT area{};
int unit = 2;
bool chinese = PRIMARYLANGID(GetUserDefaultUILanguage()) == LANG_CHINESE;
HWND perch = nullptr;
NOTIFYICONDATAW tray{};
UINT taskbarCreated;
constexpr UINT trayMessage = WM_APP + 8;
double now() {
    return std::chrono::duration<double>(std::chrono::steady_clock::now().time_since_epoch()).count();
}
double lastFrame = 0, lastMove = 0, pressedAt = 0;
bool twice = false;
bp::Vec start, offset, lastPoint;
bp::Vec mouse() {
    POINT p{};
    GetCursorPos(&p);
    return {double(p.x-area.left)/unit, double(area.bottom-p.y)/unit};
}

struct Layer {
    HWND hwnd{};
    HDC dc{};
    HBITMAP surface{};
    HGDIOBJ previous{};
    bp::C *pixels{};
    int width = 0, height = 0;
    void clear() {
        if (previous) SelectObject(dc,previous);
        if (surface) DeleteObject(surface);
        if (dc) DeleteDC(dc);
        dc = nullptr; surface = nullptr; previous = nullptr; pixels = nullptr;
    }
    ~Layer() { clear(); }
    bool draw(const bp::Grid& g, bp::Vec center, double scale) {
        const int w = bp::I(bp::W*scale), h = bp::I(bp::H*scale);
        if (w!=width || h!=height || !pixels) {
            clear();
            BITMAPINFO info{};
            info.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
            info.bmiHeader.biWidth = w;
            info.bmiHeader.biHeight = -h;
            info.bmiHeader.biPlanes = 1;
            info.bmiHeader.biBitCount = 32;
            dc = CreateCompatibleDC(nullptr);
            surface = CreateDIBSection(dc,&info,DIB_RGB_COLORS,reinterpret_cast<void**>(&pixels),nullptr,0);
            if (!surface || !dc) { clear(); return false; }
            previous = SelectObject(dc,surface);
            width = w; height = h;
        }
        // The engine uses straight ARGB. Layered windows expect premultiplied channels.
        for (int y=0;y<h;++y) {
            auto row = pixels + w*y;
            if (y && y*bp::H/h==(y-1)*bp::H/h) {
                std::memcpy(row,row-w,w*sizeof(bp::C));
                continue;
            }
            for (int x=0;x<w;++x) {
                auto c = g.px[y*bp::H/h*bp::W+x*bp::W/w], a = c>>24;
                if (a && a!=255) c=(a<<24)|((((c>>16)&255)*a/255)<<16)|((((c>>8)&255)*a/255)<<8)|((c&255)*a/255);
                row[x]=c;
            }
        }
        POINT dest{area.left+bp::I(unit*center.x-bp::OX*scale),area.bottom-bp::I(unit*center.y+bp::OY*scale)};
        POINT origin{};
        SIZE size{w,h};
        BLENDFUNCTION blend{AC_SRC_OVER,0,255,AC_SRC_ALPHA};
        if (!UpdateLayeredWindow(hwnd,nullptr,&dest,&size,dc,&origin,0,&blend,ULW_ALPHA)) return false;
        if (!IsWindowVisible(hwnd)) ShowWindow(hwnd,SW_SHOWNOACTIVATE);
        return true;
    }
} pet, prop;

void reset() {
    SystemParametersInfoW(SPI_GETWORKAREA,0,&area,0);
    world.setDisplayScale(unit);
    world.resize(double(area.right-area.left)/unit,double(area.bottom-area.top)/unit);
    world.reset({world.wide*.8,world.floor});
    perch = nullptr;
}
bool ledge(HWND window,bp::Stop& stop) {
    if (!window || window==pet.hwnd || window==prop.hwnd || !IsWindowVisible(window) ||
        IsIconic(window) || IsZoomed(window)) return false;
    RECT r{};
    if (FAILED(DwmGetWindowAttribute(window,DWMWA_EXTENDED_FRAME_BOUNDS,&r,sizeof r)) &&
        !GetWindowRect(window,&r)) return false;
    double y = double(area.bottom-r.top)/unit;
    double l = double(std::max(r.left,area.left)-area.left)/unit;
    double right = double(std::min(r.right,area.right)-area.left)/unit;
    if (right-l<65 || y<2 || y>world.tall-48) return false;
    stop = {{right-33,y},2,1.,(right-l)*.5,-1};
    return true;
}
bool frame(double dt) {
    bp::Stop s;
    if (world.onWindow()) {
        if (ledge(perch,s)) world.follow(s);
        else world.goHome();
    }
    world.step(dt,mouse(),!world.down && (GetAsyncKeyState(VK_LBUTTON)&0x8000));
    cat.paint(world.pose);
    if (!pet.draw(cat,world.pos,unit*world.scale)) return false;
    if (world.toy!=bp::None) {
        toy.paintToy(world.toy,world.now,world.spin,world.style,world.caught);
        return prop.draw(toy,world.target,unit);
    }
    if (IsWindowVisible(prop.hwnd)) ShowWindow(prop.hwnd,SW_HIDE);
    return true;
}
void menu() {
    if (world.down) return;
    HWND top = GetForegroundWindow();
    bp::Stop s;
    bool available = world.onWindow() || ledge(top,s);
    bool free = !world.inMotion() && !world.anchor && world.grounded();
    HMENU m = CreatePopupMenu();
    auto add=[&](int id,const wchar_t* zh,const wchar_t* en,bool checked=false,bool enabled=true) {
        AppendMenuW(m,MF_STRING|(enabled?0:MF_GRAYED)|(checked?MF_CHECKED:0),id,chinese?zh:en);
    };
    auto line=[&](){ AppendMenuW(m,MF_SEPARATOR,0,nullptr); };
    add(1,world.onWindow()?L"跳下窗沿":L"跳上当前窗口",world.onWindow()?L"Hop down":L"Jump onto active window",false,available);
    add(2,world.sleep?L"叫醒":L"打个盹",world.sleep?L"Wake up":L"Nap",false,free);
    add(3,L"追蝴蝶",L"Chase a butterfly",false,free);
    add(4,L"玩毛线球",L"Play with yarn",false,free);
    add(5,L"扑羽毛",L"Catch a feather",false,free);
    add(6,L"追萤火虫",L"Follow a firefly",false,free);
    line();
    add(7,L"自由散步",L"Roam",world.roam);
    add(8,L"换条围巾",L"Change scarf");
    add(9,L"小",L"Small",unit==2);
    add(10,L"中",L"Medium",unit==3);
    add(11,L"大",L"Large",unit==4);
    line();
    add(12,L"回到桌面",L"Reset position");
    add(13,L"退出 Byte",L"Quit Byte");
    POINT p{};GetCursorPos(&p);
    SetForegroundWindow(pet.hwnd);
    int id = TrackPopupMenu(m,TPM_RETURNCMD|TPM_RIGHTBUTTON,p.x,p.y,0,pet.hwnd,nullptr);
    DestroyMenu(m);
    PostMessageW(pet.hwnd,WM_NULL,0,0);
    if (top && top!=pet.hwnd && GetForegroundWindow()==pet.hwnd) SetForegroundWindow(top);
    switch (id) {
        case 1:
            if (world.onWindow()) world.goHome();
            else if (ledge(top,s)) { perch=top; world.mount(s,true); }
            break;
        case 2: world.start(world.sleep?bp::Stretch:bp::Nap); break;
        case 3: world.invite(bp::Butterfly); break;
        case 4: world.invite(bp::Yarn); break;
        case 5: world.invite(bp::Feather); break;
        case 6: world.invite(bp::Firefly); break;
        case 7: world.roam=!world.roam; break;
        case 8: world.color=(world.color+1)%4; break;
        case 9: case 10: case 11: unit=id-7; reset(); break;
        case 12: reset(); break;
        case 13: DestroyWindow(pet.hwnd); break;
    }
}
LRESULT CALLBACK dispatch(HWND hwnd,UINT msg,WPARAM wp,LPARAM lp) {
    if (hwnd!=pet.hwnd) return DefWindowProcW(hwnd,msg,wp,lp);
    auto& w=world;
    switch (msg) {
        case WM_MOUSEACTIVATE: return MA_NOACTIVATE;
        case WM_TIMER: {
            double t=now();
            frame(std::clamp(t-lastFrame,0.,.12));
            lastFrame=t; return 0;
        }
        case WM_SETTINGCHANGE:
            if (wp!=SPI_SETWORKAREA) break;
            [[fallthrough]];
        case WM_DISPLAYCHANGE: reset(); return 0;
        case WM_LBUTTONDOWN: case WM_LBUTTONDBLCLK:
            SetCapture(hwnd);
            twice=msg==WM_LBUTTONDBLCLK;
            lastMove=pressedAt=now();
            lastPoint=start=mouse(); offset=start-w.pos;
            w.press(offset,cat.head); return 0;
        case WM_MOUSEMOVE:
            if (w.down && GetCapture()==hwnd) {
                auto p=mouse();
                if (!w.grabbed && bp::norm(p-start)*unit>4) w.beginDrag();
                if (w.grabbed) {
                    double t=now();
                    w.pos=w.inside(p-offset);
                    if (t-lastMove>.003) {
                        w.dragV=w.dragV*.48+(p-lastPoint)*(.52/(t-lastMove));
                        lastPoint=p;lastMove=t;
                    }
                }
            }
            return 0;
        case WM_LBUTTONUP: case WM_CAPTURECHANGED:
            if (w.down) {
                if (w.grabbed) w.drop(msg==WM_LBUTTONUP && now()-lastMove<.08?w.dragV:bp::Vec{});
                else w.release(twice,now()-pressedAt);
            }
            if (msg==WM_LBUTTONUP && GetCapture()==hwnd) ReleaseCapture();
            return 0;
        case WM_RBUTTONUP: menu(); return 0;
        case trayMessage:
            if (lp==WM_RBUTTONUP || lp==WM_LBUTTONUP) menu();
            return 0;
        case WM_DESTROY:
            KillTimer(hwnd,1);Shell_NotifyIconW(NIM_DELETE,&tray);
            DestroyWindow(prop.hwnd);PostQuitMessage(0);return 0;
    }
    if (msg==taskbarCreated && taskbarCreated) { Shell_NotifyIconW(NIM_ADD,&tray); return 0; }
    return DefWindowProcW(hwnd,msg,wp,lp);
}
}
int WINAPI WinMain(HINSTANCE app,HINSTANCE,LPSTR args,int) {
    SetProcessDPIAware();
    WNDCLASSW wc{};
    wc.style=CS_DBLCLKS; wc.lpfnWndProc=dispatch; wc.hInstance=app;
    wc.hCursor=LoadCursorW(nullptr,IDC_HAND); wc.hIcon=LoadIconW(app,MAKEINTRESOURCEW(1));
    wc.lpszClassName=L"BytePixelPreview";
    if (!RegisterClassW(&wc)) return 1;
    auto create=[&](DWORD flags) {
        return CreateWindowExW(WS_EX_LAYERED|WS_EX_TOOLWINDOW|WS_EX_TOPMOST|WS_EX_NOACTIVATE|flags,
            wc.lpszClassName,L"Byte",WS_POPUP,0,0,1,1,nullptr,nullptr,app,nullptr);
    };
    prop.hwnd=create(WS_EX_TRANSPARENT);pet.hwnd=create(0);
    if (!pet.hwnd || !prop.hwnd) return 2;
    reset();
    if (!frame(0)) return 3;
    if (!std::strcmp(args,"--smoke")) {
        world.invite(bp::Butterfly);
        bool rendered=false;
        for (int i=0;i<120;i++) {
            if (!frame(.025)) return 4;
            rendered |= !!IsWindowVisible(prop.hwnd);
        }
        DestroyWindow(pet.hwnd);
        return rendered?0:5;
    }
    taskbarCreated=RegisterWindowMessageW(L"TaskbarCreated");
    tray.cbSize=sizeof(tray);tray.hWnd=pet.hwnd;tray.uID=1;
    tray.uFlags=NIF_ICON|NIF_TIP|NIF_MESSAGE;tray.uCallbackMessage=trayMessage;
    tray.hIcon=wc.hIcon;std::wcscpy(tray.szTip,L"Byte");
    Shell_NotifyIconW(NIM_ADD,&tray);
    lastFrame=now();
    if (!SetTimer(pet.hwnd,1,30,nullptr)) { DestroyWindow(pet.hwnd);return 6; }
    MSG msg{};
    while (GetMessageW(&msg,nullptr,0,0)>0) { TranslateMessage(&msg);DispatchMessageW(&msg); }
    return 0;
}
