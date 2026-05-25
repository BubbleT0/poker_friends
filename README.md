# Poker Friends 德州扑克朋友私局 H5

一个可运行的线上德州扑克 H5 小软件：手机浏览器打开即可创建房间、加入房间、实时操作、自动发牌、自动比牌、边池结算和虚拟筹码结算。

> 仅供朋友娱乐和技术学习。默认只有虚拟筹码，不包含充值、提现、真钱结算、抽水等功能。

## 本版新增

- 朋友不在同一个 Wi-Fi 下也能玩：支持公网部署，后端可直接托管前端构建产物。
- 边池结算：支持多人 All-in 后按主池/边池分别比牌和分配。
- 断线/刷新重连：浏览器本地保存 `playerToken`，重连后回到原座位。
- 操作倒计时：房主创建房间时设置秒数，超时自动 Check；不能 Check 时自动 Fold。
- 手机 H5 UI：复制公网链接 + 房间码，朋友手机浏览器直接加入。

## 本地开发

```bash
cd poker-friends
npm install
npm run install:all
npm run dev
```

打开：

- 电脑：http://localhost:5173
- 同 Wi-Fi 手机：http://你的电脑局域网IP:5173

## 公网部署：朋友不在同一个 Wi-Fi 下怎么玩

核心思路是：把这个项目部署到一台公网服务器，朋友访问公网 URL。

### 方式 A：普通云服务器 / VPS

服务器需要安装 Node.js 20+。

```bash
cd poker-friends
npm install
npm run install:all
npm run build
PORT=3001 npm run start
```

然后开放服务器的 3001 端口，访问：

```text
http://你的服务器公网IP:3001
```

更正式一点可以用 Nginx 反向代理到 3001，并配置 HTTPS 域名。

### 方式 B：Docker

```bash
docker build -t poker-friends .
docker run -p 3001:3001 poker-friends
```

访问：

```text
http://你的服务器公网IP:3001
```

## 玩法说明

1. 一个人创建房间，得到房间码。
2. 把网页链接和房间码发给朋友。
3. 朋友用手机浏览器打开网页，输入昵称和房间码加入。
4. 房主点击开始游戏。
5. 玩家按顺序 Fold / Check / Call / Raise / All-in。
6. 系统自动推进 Preflop / Flop / Turn / River / Showdown。
7. 系统自动比牌，支持主池和边池结算。
8. 掉线或刷新后，用原浏览器打开页面会自动重连；也可以手动点击“按原座位重连”。

## 重要限制

当前版本为了简单，游戏状态存在服务端内存里：

- 服务重启后房间会消失。
- 多台服务器实例之间不能共享房间。
- 如果要正式长期使用，建议下一步接 Redis 保存房间状态和定时器状态。

## 技术栈

- 前端：React + Vite + CSS 响应式 UI
- 后端：Node.js + Express + Socket.IO
- 状态：后端内存 Map
- 身份恢复：localStorage 保存 playerToken

## 项目结构

```text
poker-friends/
├── client/              # React H5 前端
├── server/              # Express + Socket.IO 后端
├── Dockerfile
└── README.md
```
