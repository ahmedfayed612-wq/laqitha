cmake_minimum_required(VERSION 3.20)
project(laqitha_api CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
if(NOT CMAKE_BUILD_TYPE)
  set(CMAKE_BUILD_TYPE Release)
endif()

find_package(Drogon CONFIG REQUIRED)
find_package(OpenSSL REQUIRED)

include(FetchContent)
# Header-only JWT library with EdDSA (Ed25519) support, used to verify Neon Auth tokens.
FetchContent_Declare(jwt-cpp
  URL https://github.com/Thalhammer/jwt-cpp/archive/refs/tags/v0.7.1.tar.gz
  DOWNLOAD_EXTRACT_TIMESTAMP TRUE)
set(JWT_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
FetchContent_MakeAvailable(jwt-cpp)

# Everything except main.cpp is a library so the tests can link it.
add_library(laqitha_core STATIC
  src/db.cpp src/auth.cpp src/storage.cpp src/listings.cpp src/claims.cpp src/notifications.cpp)
target_include_directories(laqitha_core PUBLIC include)
target_link_libraries(laqitha_core PUBLIC Drogon::Drogon OpenSSL::Crypto jwt-cpp::jwt-cpp)
target_compile_options(laqitha_core PRIVATE -Wall -Wextra -Wno-deprecated-declarations)

add_executable(laqitha_api src/main.cpp)
target_link_libraries(laqitha_api PRIVATE laqitha_core)

option(BUILD_TESTS "Build GoogleTest unit tests" ON)
if(BUILD_TESTS)
  FetchContent_Declare(googletest
    URL https://github.com/google/googletest/archive/refs/tags/v1.15.2.tar.gz
    DOWNLOAD_EXTRACT_TIMESTAMP TRUE)
  set(INSTALL_GTEST OFF CACHE BOOL "" FORCE)
  FetchContent_MakeAvailable(googletest)
  enable_testing()
  add_executable(api_tests tests/api_tests.cpp)
  target_link_libraries(api_tests PRIVATE laqitha_core GTest::gtest_main)
  include(GoogleTest)
  gtest_discover_tests(api_tests)
endif()
