import { ApolloProvider } from "@apollo/client";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { apolloClient } from "./apollo";
import Layout from "./components/Layout";
import Overview from "./pages/Overview";
import Infrastructure from "./pages/Infrastructure";
import Design from "./pages/Design";
import Fabrication from "./pages/Fabrication";
import Packaging from "./pages/Packaging";
import Testing from "./pages/Testing";
import Product from "./pages/Product";
import ChipLifecycle from "./pages/ChipLifecycle";

function App() {
  return (
    <ApolloProvider client={apolloClient}>
      <BrowserRouter>
        <Layout>
          <Routes>
            <Route path="/" element={<Overview />} />
            <Route path="/infrastructure" element={<Infrastructure />} />
            <Route path="/design" element={<Design />} />
            <Route path="/fabrication" element={<Fabrication />} />
            <Route path="/packaging" element={<Packaging />} />
            <Route path="/testing" element={<Testing />} />
            <Route path="/product" element={<Product />} />
            <Route path="/chip/:chipId" element={<ChipLifecycle />} />
          </Routes>
        </Layout>
      </BrowserRouter>
    </ApolloProvider>
  );
}

export default App;
