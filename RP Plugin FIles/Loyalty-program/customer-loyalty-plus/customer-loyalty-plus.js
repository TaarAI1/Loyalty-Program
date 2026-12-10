prismApp.controller('CustomerLoyaltyPlus', [
  '$scope',
  '$http',
  '$uibModal',
  '$q',
  '$window',
  'Toast',
  function ($scope, $http, $uibModal, $q, $window, Toast) {

    $scope.openLoyaltyPlus = function () {
      $window.open('https://loyaltyplus.taar.uk/login', '_blank');
    };

  }
]);