io.on("io_subscribe", (socket, path) => {});

const test = router.routes.test[":id"];
// expected type: RouteHandler<"/test/:id", { result: string; }>

const test3 = router.handlerMap["/test/:id"];
// expected type: RouteHandler<"/test/:id", { result: string; }>

const store = await router.getStore("/test/123");
store.params.id === "123"; // true
store.state.result = "bla"; // will broadcast the change to all subscribers
