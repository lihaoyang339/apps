# RearTools 0.4.2

适配小米 18 Pro Max 国行版，测试系统为 OS4.0.31.0.XEOCNXM，背屏为 976 × 596。

## 打开与退出

- 解锁后轻点 RearTools 图标。启动页会自动退出，工具页在背屏单独运行。长按应用图标可进入临时设置。
- 点 RearPad，顶部可切换「触控板」和「刷视频」。右上角「退出」回到原厂背屏。主屏设置页不需要保持打开。
- 主屏指针和滑动通过「设置 → 无障碍 → 已下载的应用 → RearPad · 主屏指针」提供。只在使用背屏工具、主屏亮着且解锁时转发操作，不读取屏幕内容。关闭这项权限即可停用跨屏控制。
- 背屏触点与手指同向。主屏圆点默认横向镜像，纵向同向。可在背屏偏好中切换「主屏镜像」。轻点选择，双指滚动。
- 「刷视频」隐藏指针。单指上滑切到下一条，下滑返回上一条。滑动需超过触控区高度的 18%，且竖直距离至少为横向的 1.35 倍。轻点不会代点。视频应用自行决定滑动后的动作。
- 侧边入口是可选服务，独立于输入权限。原厂首页的右滑相机由小米处理。本次更新未开启左滑服务，未修改相机和系统手势。
- 抬起唤醒由原应用提供临时传感器服务，系统回收或重启后可能需要重新启动。没有写入 ROM。锁屏后工具页不接管原厂背屏。

## 独立壁纸

随附的 wallpaper-v2 是另一套可独立导入小米主题库的资源。它在小米预览里可以操作背屏计时器和本机排练工具，不会调用输入服务。主题库本地预览和「我的壁纸」生效列表是两个状态。此机上自制包未获得小米主题应用授权。

## 构建与测试

使用 JDK、Android SDK Platform 35 及 Build Tools 35.0.0。执行 scripts/build.sh，得到 build/RearTools-0.4.2.apk。首次本地构建会创建测试密钥。此源码包未含设备签名私钥，其他密钥签名的 APK 无法直接覆盖设备上已安装的版本。

安装 jsdom 后运行 node --test tests/panel.cjs 进行界面和事件测试。原生手势测试可在项目目录运行以下命令。

```sh
mkdir -p build/test
javac --release 11 -d build/test app/src/studio/reartools/EdgeSwipe.java app/src/studio/reartools/LiftGesture.java app/src/studio/reartools/VideoSwipe.java tests/*.java
java -cp build/test studio.reartools.VideoSwipeTest
java -cp build/test studio.reartools.EdgeSwipeTest
java -cp build/test studio.reartools.LiftGestureTest
```

独立壁纸工程位于 wallpaper-v2 目录。保留现有图层时，进入该目录并依次执行 python3 src/build.py、node src/check.cjs 和 python3 src/pack.py dist。检查脚本需 jsdom 和 @napi-rs/canvas。
